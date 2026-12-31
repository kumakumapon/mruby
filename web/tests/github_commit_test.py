"""Exercise the local helper without sending anything to GitHub."""
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
import sys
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

    def fake(self, path, data=None):
        self.assertTrue(path.startswith("repos/user/project/"))
        if data is not None:
            self.writes.append((path, data))
            return {"sha": "b" * 40, "html_url": "https://github.com/user/project/pull/1"}
        if "/matching-refs/" in path:
            return [{"ref": "refs/heads/" + name} for name in ["existing", "topic/one", "feature2"]]
        if path.endswith("heads/main"):
            return {"object": {"sha": self.sha}}
        if path.endswith("heads/feature"):
            return {"object": {"sha": "b" * 40}}
        if "/git/commits/" in path:
            return {"tree": {"sha": "tree"}}
        if "/git/trees/" in path:
            return {"tree": [dict(path=p, mode="100755", sha="blob", type="blob")
                             for p in ["app.rb", "lib/a.rb", "untouched.rb", "lib/file"]] +
                    [dict(path="lib", type="tree"), dict(path="vendor", type="commit")]}
        self.assertTrue(path.endswith("/blobs/blob"))
        return {"content": "YQ=="}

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
        for name in ["topic", "AB12" * 10]:
            self.plan["name"] = name
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.submit()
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
