"""Import private Ruby files or review changes.json and create a GitHub branch and optional PR."""
import base64
import difflib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import unicodedata


LIMIT = 128 * 1024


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


def repository(value):
    return re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_][A-Za-z0-9_.-]*", value)


def branch(value):
    return (len(value) <= 100 and ".." not in value and not value.startswith("refs/")
            and not re.fullmatch(r"[a-fA-F0-9]{40}", value)
            and all(re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*", part)
                    and not part.endswith((".", ".lock")) for part in value.split("/")))


def ruby_path(path):
    key = unicodedata.normalize("NFC", path)
    require(len(path.encode("utf-16-le")) <= 512 and re.fullmatch(r"(?:[\w-]{1,64}/){0,8}[\w-]{1,64}\.rb", key),
            "Ruby ファイルのパスが不正です。")
    return key


def private_id(repo):
    info = api("repos/" + repo)
    require(info["private"] is True and info["visibility"] == "private"
            and info["full_name"].lower() == repo.lower()
            and type(info["id"]) is int and 0 < info["id"] < 2 ** 53,
            "指定した非公開リポジトリを確認できません。")
    return info["id"]


def head(root, name):
    ref = api(root + "/git/ref/heads/" + name)
    obj = ref["object"]
    require(ref["ref"] == "refs/heads/" + name and obj["type"] == "commit"
            and re.fullmatch("[a-f0-9]{40}", obj["sha"]), "ブランチを確認できません。")
    return obj["sha"]


def snapshot(root, sha):
    tree = api(root + "/git/commits/" + sha)["tree"]["sha"]
    listing = api(root + "/git/trees/" + tree + "?recursive=1")
    require(not listing.get("truncated"), "全パスを確認できません。")
    return tree, {item["path"]: item for item in listing["tree"]}


def source(root, entry):
    require(entry and entry["type"] == "blob" and entry["mode"] in ("100644", "100755")
            and entry["size"] <= LIMIT, "128 KiB 以内の通常ファイルを指定してください。")
    blob = api(root + "/git/blobs/" + entry["sha"])
    require(blob["encoding"] == "base64", "ファイルを取得できません。")
    raw = base64.b64decode(blob["content"])
    require(len(raw) == entry["size"] and b"\0" not in raw, "ファイルの内容が不正です。")
    return raw.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")


def import_private(repo, name, paths):
    require(repository(repo) and branch(name), "リポジトリ・ブランチが不正です。")
    require(1 <= len(paths) <= 32 and "main.rb" not in paths[1:], "1〜32 件のファイルを指定し、main.rb は先頭に置いてください。")
    require(len({ruby_path(path) for path in paths}) == len(paths), "ファイル名が重複しています。")
    repo_id = private_id(repo)
    root = "repos/" + repo
    sha = head(root, name)
    _, entries = snapshot(root, sha)
    require(all(path in entries for path in paths), "存在しないファイルがあります。")
    require(sum(entries[path].get("size", 0) for path in paths) <= LIMIT, "ソースの上限は合計 128 KiB です。")
    files = []
    for path in paths:
        text = source(root, entries[path])
        require(text.count("\n") < 65535, path + " の行数の上限は 65,535 行です。")
        files.append({"path": path, "source": text})
    project = {"format": "mruby-github-private-v1", "repo": repo, "branch": name, "sha": sha,
               "repoId": repo_id, "files": files}
    with open("github-private.json", "x", encoding="utf-8",
              opener=lambda filename, flags: os.open(filename, flags, 0o600)) as output:
        json.dump(project, output, ensure_ascii=False)
    print("github-private.json を保存しました。非公開のソースを含むため、共有しないでください。")


def visible(value):
    # Quote terminal controls, including bidi overrides in untrusted source.
    return "".join(c if c.isprintable() else ascii(c)[1:-1] for c in value)


def review(plan, ask=input):
    repo, base, sha, name = (plan[k] for k in ("repo", "branch", "sha", "name"))
    message, title, body = (plan[k] for k in ("message", "title", "body"))
    require(repository(repo)
            and branch(base) and branch(name) and name != base and re.fullmatch("[a-f0-9]{40}", sha),
            "リポジトリ・ブランチ・SHA が不正です。")
    require(message.strip() and title.strip() and isinstance(body, str), "コミット文・PR 情報が不正です。")
    files = plan["files"]
    require(0 < len(files) <= 64, "ファイル数が不正です。")
    root = "repos/" + repo
    private = plan.get("private", False)
    require((private is True and type(plan.get("repoId")) is int)
            or (private is False and "repoId" not in plan), "非公開リポジトリの指定が不正です。")

    def check_destination():
        if private:
            require(private_id(repo) == plan["repoId"], "送信先が読み込み元と異なります。")

    def check_head(ref, expected):
        require(head(root, ref) == expected, ref + " が変更されました。差分を再確認してください。")

    check_destination()
    check_head(base, sha)
    # A single prefix query covers existing parents, the target and its children.
    existing = api(root + "/git/matching-refs/heads/" + name.split("/")[0])
    target = "refs/heads/" + name
    require(not any(item["ref"] == target or item["ref"].startswith(target + "/")
                    or target.startswith(item["ref"] + "/") for item in existing),
            "既存ブランチと名前が競合します。別の新規ブランチ名を指定してください。")
    tree, entries = snapshot(root, sha)
    print(f"GitHub  {repo}  {base} @ {sha} → 新規ブランチ {name}", "（非公開）" if private else "")
    updates = []
    seen = set()
    for file in files:
        path, old, new = (file[k] for k in ("path", "before", "after"))
        key = ruby_path(path)
        require(key not in seen and old != new, "重複または不正な Ruby ファイルです。")
        seen.add(key)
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
            require(source(root, entry) == old, path + " の元データが一致しません。")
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
    check_destination()
    # Publish the ref last. A concurrent branch creation fails without updating it.
    new_tree = api(root + "/git/trees", {"base_tree": tree, "tree": updates})["sha"]
    check_destination()
    new_sha = api(root + "/git/commits", {"message": message, "tree": new_tree, "parents": [sha]})["sha"]
    check_destination()
    api(root + "/git/refs", {"ref": target, "sha": new_sha})
    print(f"https://github.com/{repo}/commit/{new_sha}")
    print(f"https://github.com/{repo}/compare/{base}...{name}")
    if ask("この変更で Pull Request を作成するには pr と入力 > ") != "pr":
        return
    check_head(base, sha)
    check_head(name, new_sha)
    check_destination()
    pr = api(root + "/pulls", {"head": name, "base": base, "title": title, "body": body})
    print(pr["html_url"])


if __name__ == "__main__":
    try:
        if len(sys.argv) == 1:
            raw = Path(__file__).with_name("changes.json").read_bytes()
            require(len(raw) <= 2 * 1024 * 1024, "変更データが大きすぎます。")
            review(json.loads(raw))
        elif len(sys.argv) >= 5 and sys.argv[1] == "import":
            import_private(sys.argv[2], sys.argv[3], sys.argv[4:])
        else:
            sys.exit("使い方: python3 -I github_commit.py import OWNER/REPO BRANCH PATH.rb [PATH.rb ...]")
    except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.CalledProcessError, EOFError) as error:
        sys.exit("停止しました。GitHub の状態を確認してください。 " + visible(str(error)))
