"""Exercise the local helper without sending anything to GitHub."""
import base64
from contextlib import redirect_stdout
from io import StringIO
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import github_commit


class Review(unittest.TestCase):
    def setUp(self):
        self.sha = "a" * 40
        self.plan = dict(repo="user/project", branch="main", name="feature", sha=self.sha,
                         message="Change", title="Proposal", body="Example", files=[
                             dict(path="lib/a.rb", before="a", after=None),
                             dict(path="app.rb", before="a", after="b"),
                             dict(path="new.rb", before=None, after="c")])
        self.writes = []
        self.info = dict(private=True, visibility="private", full_name=self.plan["repo"], id=1234)
        self.blob = b"a"
        self.reads = []

    def fake(self, path, data=None):
        if path == "repos/user/project":
            self.reads.append(len(self.writes))
            return self.info
        self.assertTrue(path.startswith("repos/user/project/"))
        if data is not None:
            self.writes.append((path, data))
            return {"sha": "b" * 40, "html_url": "https://github.com/user/project/pull/1"}
        if "/matching-refs/" in path:
            prefix = path.split("/matching-refs/heads/")[1]
            return [{"ref": "refs/heads/" + name} for name in ["existing", "topic/one", "feature2"]
                    if name.startswith(prefix)]
        if "/git/ref/heads/" in path:
            name = path.split("/git/ref/heads/")[1]
            self.assertIn(name, ["main", "release/v1", "feature", "topic/two/part"])
            sha = self.sha if name in ("main", "release/v1") else "b" * 40
            return {"ref": "refs/heads/" + name, "object": {"sha": sha, "type": "commit"}}
        if "/git/commits/" in path:
            return {"tree": {"sha": "tree"}}
        if "/git/trees/" in path:
            return {"tree": [dict(path=p, mode="100755", sha="blob", type="blob", size=len(self.blob))
                             for p in ["app.rb", "lib/a.rb", "untouched.rb", "lib/file"]] +
                    [dict(path="lib", type="tree"), dict(path="vendor", type="commit")]}
        self.assertTrue(path.endswith("/blobs/blob"))
        return {"content": base64.b64encode(self.blob).decode(), "encoding": "base64"}

    def submit(self, *answers):
        prompts = iter(answers)
        with patch.object(github_commit, "api", self.fake), redirect_stdout(StringIO()):
            github_commit.review(self.plan, lambda _: next(prompts))

    def test_publish(self):
        self.submit("commit", "pr")
        tree, commit, ref, pr = self.writes
        self.assertEqual(tree[1]["base_tree"], "tree")
        self.assertEqual(tree[1]["tree"], [
            dict(path="lib/a.rb", type="blob", mode="100755", sha=None),
            dict(path="app.rb", type="blob", mode="100755", content="b"),
            dict(path="new.rb", type="blob", mode="100644", content="c")])
        self.assertEqual(commit[1]["parents"], [self.sha])
        self.assertEqual(ref[1]["ref"], "refs/heads/feature")
        self.assertEqual(pr, ("repos/user/project/pulls",
                              dict(base="main", head="feature", title="Proposal", body="Example")))

    def test_cancel(self):
        self.submit("")
        self.assertFalse(self.writes)
        self.submit("commit", "")
        self.assertEqual(len(self.writes), 3)

    def test_branch_conflicts(self):
        for name in ["topic", "topic/one", "topic/one/sub", "existing/sub", "AB12" * 10, "refs/heads/test",
                     "/feature", "feature/", "a//b", "a/-b", "a/.b", "a/b.", "a/b.lock/test", "a/b..c",
                     "a/b?c", "a/b#c", "a/b c", "x/" + "a" * 99]:
            self.plan["name"] = name
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.submit()
        self.assertFalse(self.writes)

    def test_nested_branches(self):
        self.plan.update(branch="release/v1", name="topic/two/part")
        self.submit("commit", "pr")
        self.assertEqual(self.writes[2][1]["ref"], "refs/heads/topic/two/part")
        self.assertEqual(self.writes[3][1]["base"], "release/v1")
        self.assertEqual(self.writes[3][1]["head"], "topic/two/part")
        self.assertEqual(self.reads, [])

    def test_private_send(self):
        self.plan.update(branch="release/v1", name="topic/two/part", private=True, repoId=1234)
        self.submit("commit", "pr")
        self.assertEqual(len(self.writes), 4)
        self.assertEqual(self.reads, [0, 0, 1, 2, 3])

    def test_private_destination_changed(self):
        self.plan.update(private=True, repoId=1234)
        for change in [dict(id=1235), dict(private=False), dict(visibility="internal"), dict(full_name="user/elsewhere")]:
            with self.subTest(change=change), patch.dict(self.info, change), self.assertRaises(ValueError):
                self.submit()
        with patch.dict(self.plan, private=False), self.assertRaises(ValueError):
            self.submit()
        self.assertFalse(self.writes)
        for when in ["commit", "pr"]:
            self.writes.clear()
            self.info["private"] = True
            prompts = iter(["commit", "pr"])

            def change_visibility(_):
                answer = next(prompts)
                if answer == when:
                    self.info["private"] = False
                return answer

            with patch.object(github_commit, "api", self.fake), redirect_stdout(StringIO()), self.assertRaises(ValueError):
                github_commit.review(self.plan, change_visibility)
            self.assertEqual(len(self.writes), 0 if when == "commit" else 3)

    def test_private_import(self):
        self.blob = '\ufeffputs "こんにちは"\r\n'.encode()
        self.info["description"] = "not exported"
        with TemporaryDirectory() as temp, patch.object(github_commit, "api", self.fake), redirect_stdout(StringIO()):
            cwd = Path.cwd()
            os.chdir(temp)
            try:
                paths = ["app.rb", "lib/a.rb"]
                github_commit.import_private("user/project", "release/v1", paths)
                output = Path("github-private.json")
                if os.name == "posix":
                    self.assertEqual(output.stat().st_mode & 0o777, 0o600)
                expected = dict(format="mruby-github-private-v1", repo="user/project", repoId=1234,
                                branch="release/v1", sha=self.sha,
                                files=[dict(path=p, source='puts "こんにちは"\n') for p in paths])
                self.assertEqual(json.loads(output.read_bytes()), expected)
                with self.assertRaises(FileExistsError):
                    github_commit.import_private("user/project", "main", ["app.rb"])
                self.assertEqual(json.loads(output.read_bytes()), expected)
            finally:
                os.chdir(cwd)
        self.assertFalse(self.writes)

    def test_private_rejections(self):
        with patch.object(github_commit, "api", self.fake):
            for paths in [[], ["a.rb"] * 33, ["app.rb", "main.rb"], ["app.rb", "app.rb"], ["../a.rb"],
                          ["a.js"], ["missing.rb"], ["a" * 65 + ".rb"]]:
                with self.subTest(paths=paths), self.assertRaises(ValueError):
                    github_commit.import_private("user/project", "main", paths)
            with patch.dict(self.info, private=False), self.assertRaises(ValueError):
                github_commit.import_private("user/project", "main", ["app.rb"])
            for self.blob in [b"x" * 65537, b"\0", b"\xff", b"\n" * 65535]:
                with self.assertRaises(ValueError):
                    github_commit.import_private("user/project", "main", ["app.rb", "lib/a.rb"])
        self.assertFalse(self.writes)

    def test_nested_addition(self):
        for path in ["lib/file/sub/new.rb", "vendor/new.rb"]:
            self.plan["files"] = [dict(path=path, before=None, after="c")]
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "ディレクトリ"):
                self.submit()
        self.assertFalse(self.writes)
        self.plan["files"] = [dict(path="lib/sub/new.rb", before=None, after="c")]
        self.submit("commit", "pr")
        self.assertEqual(self.writes[0][1]["tree"][0]["path"], "lib/sub/new.rb")

    def test_reject(self):
        for key, value in (("sha", "c" * 40), ("name", "main"), ("name", "existing"), ("name", "../wrong"),
                           ("repo", "other/../project"), ("files", [dict(path="app.rb", before=None, after="c")]),
                           ("files", [dict(path="../other.rb", before=None, after="c")]),
                           ("files", [dict(path="app.rb", before="changed", after="b")])):
            previous = self.plan[key]
            self.plan[key] = value
            with self.assertRaises(ValueError):
                self.submit("commit", "pr")
            self.assertFalse(self.writes)
            self.plan[key] = previous


if __name__ == "__main__":
    unittest.main()
