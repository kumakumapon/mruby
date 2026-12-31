"""Review changes.json locally, then create a new GitHub branch and optional PR."""
import base64
import difflib
import json
from pathlib import Path
import re
import subprocess
import sys


def api(path, data=None):
    args = ["gh", "api", "--hostname", "github.com", path]
    if data is not None:
        args.extend(["--method", "POST", "--input", "-"])
    result = subprocess.run(args, input=json.dumps(data).encode() if data is not None else b"",
                            stdout=subprocess.PIPE, check=True)
    return json.loads(result.stdout)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def branch(value):
    return (re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}", value)
            and ".." not in value and not value.endswith((".", ".lock"))
            and not re.fullmatch(r"[a-fA-F0-9]{40}", value))


def visible(value):
    # Quote terminal controls, including bidi overrides in untrusted source.
    return "".join(c if c.isprintable() else ascii(c)[1:-1] for c in value)


def review(plan, ask=input):
    repo, base, sha, name = (plan[k] for k in ("repo", "branch", "sha", "name"))
    message, title, body = (plan[k] for k in ("message", "title", "body"))
    require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_][A-Za-z0-9_.-]*", repo)
            and branch(base) and branch(name) and name != base and re.fullmatch("[a-f0-9]{40}", sha),
            "リポジトリ・ブランチ・SHA が不正です。")
    require(message.strip() and title.strip() and isinstance(body, str), "コミット文・PR 情報が不正です。")
    files = plan["files"]
    require(0 < len(files) <= 64, "ファイル数が不正です。")
    root = "repos/" + repo

    def check_head(ref, expected):
        current = api(root + "/git/ref/heads/" + ref)["object"]["sha"]
        require(current == expected, ref + " が変更されました。差分を再確認してください。")

    check_head(base, sha)
    existing = api(root + "/git/matching-refs/heads/" + name)
    target = "refs/heads/" + name
    require(not any(item["ref"] == target or item["ref"].startswith(target + "/") for item in existing),
            "既存ブランチと名前が競合します。別の新規ブランチ名を指定してください。")
    commit = api(root + "/git/commits/" + sha)
    tree = commit["tree"]["sha"]
    listing = api(root + "/git/trees/" + tree + "?recursive=1")
    require(not listing.get("truncated"), "全パスを確認できません。")
    entries = {item["path"]: item for item in listing["tree"]}
    print(f"GitHub  {repo}  {base} @ {sha} → 新規ブランチ {name}")
    updates = []
    seen = set()
    for file in files:
        path, old, new = (file[k] for k in ("path", "before", "after"))
        require(re.fullmatch(r"(?:[\w-]{1,64}/){0,8}[\w-]{1,64}\.rb", path) and path not in seen
                and old != new, "重複または不正な Ruby ファイルです。")
        seen.add(path)
        require(all(v is None or (isinstance(v, str) and "\0" not in v) for v in (old, new)), path)
        entry = entries.get(path)
        require((old is None) == (entry is None), path + " の追加・変更が競合しています。")
        if entry is None:
            for parent in Path(path).parents:
                prefix = parent.as_posix()
                require(prefix not in entries or entries[prefix]["type"] == "tree",
                        prefix + " はディレクトリではないため " + path + " を追加できません。")
        mode = "100644"
        if entry:
            mode = entry["mode"]
            require(mode in ("100644", "100755") and entry.get("size", 0) <= 131072, path)
            blob = api(root + "/git/blobs/" + entry["sha"])
            original = base64.b64decode(blob["content"]).decode("utf-8-sig")
            require(original.replace("\r\n", "\n").replace("\r", "\n") == old, path + " の元データが一致しません。")
        operation = "追加" if old is None else "削除" if new is None else "変更"
        print(operation, path)
        for line in difflib.unified_diff((old or "").split("\n"), (new or "").split("\n"),
                                         fromfile=path, tofile=path, lineterm=""):
            print(visible(line))
        update = {"path": path, "mode": mode, "type": "blob"}
        if new is None:
            update["sha"] = None
        else:
            update["content"] = new
        updates.append(update)

    print("コミット", visible(message))
    print("PR", visible(title), visible(body), sep="\n")
    if ask("選択した変更を GitHub の新規ブランチに送信するには commit と入力 > ") != "commit":
        return
    check_head(base, sha)
    # Publish the ref last. A concurrent branch creation fails without updating it.
    new_tree = api(root + "/git/trees", {"base_tree": tree, "tree": updates})["sha"]
    new_sha = api(root + "/git/commits", {"message": message, "tree": new_tree, "parents": [sha]})["sha"]
    api(root + "/git/refs", {"ref": target, "sha": new_sha})
    print(f"https://github.com/{repo}/commit/{new_sha}")
    print(f"https://github.com/{repo}/compare/{base}...{name}")
    if ask("この変更で Pull Request を作成するには pr と入力 > ") != "pr":
        return
    check_head(base, sha)
    check_head(name, new_sha)
    pr = api(root + "/pulls", {"head": name, "base": base, "title": title, "body": body})
    print(pr["html_url"])


if __name__ == "__main__":
    try:
        raw = Path(__file__).with_name("changes.json").read_bytes()
        require(len(raw) <= 2 * 1024 * 1024, "変更データが大きすぎます。")
        review(json.loads(raw))
    except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.CalledProcessError, EOFError) as error:
        sys.exit("停止しました。GitHub の状態を確認してください。 " + visible(str(error)))
