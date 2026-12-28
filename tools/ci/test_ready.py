"""End-to-end checkpoints on disposable branches with no configured remote."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

READY = Path(__file__).with_name("ready.sh").resolve()


class ReadyTests(unittest.TestCase):
    def test_local_checkpoint(self):
        for case in ("normal", "partial", "ignored", "link", "trunk", "untracked",
                     "empty", "wrong-base", "empty-subject"):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as tmp:
                self.exercise(Path(tmp), case)

    def exercise(self, path, case):
        env = {"PATH": os.environ["PATH"], "HOME": str(path), "GIT_CONFIG_NOSYSTEM": "1",
               "GIT_TERMINAL_PROMPT": "0"}

        def git(*args):
            return subprocess.check_output(["git", *args], cwd=path, env=env,
                                           text=True, stderr=subprocess.DEVNULL).strip()

        git("init", "-q", "-b", "main")
        git("config", "user.name", "Fixture")
        git("config", "user.email", "fixture@example.invalid")
        (path / ".gitignore").write_text(".env\n")
        git("add", "--", ".gitignore")
        git("commit", "-qm", "base")
        base = git("rev-parse", "main")
        if case != "trunk":
            git("switch", "-qc", "fix/example")
        if case == "wrong-base":
            git("commit", "-qm", "ahead", "--allow-empty")
        before = git("rev-parse", "HEAD")
        file = path / (".env" if case == "ignored" else "example.txt")
        if case == "link":
            file.symlink_to(".gitignore")
        elif case != "empty":
            file.write_text("fixture\n")
        if case != "empty":
            git("add", "-f", "--", file.name)
        if case == "partial":
            file.write_text("changed")
        if case == "untracked":
            (path / "extra.txt").write_text("extra")
        result = subprocess.run(["bash", str(READY), "" if case == "empty-subject" else "test: topic"],
                                cwd=path, env=env, capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, case == "normal", result.stderr)
        self.assertEqual(git("rev-parse", "main"), base)
        self.assertEqual(git("remote"), "")
        self.assertEqual(git("rev-parse", "HEAD") != before, case == "normal")

    def test_pending_operation_in_linked_worktree(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = {"PATH": os.environ["PATH"], "HOME": tmp, "GIT_CONFIG_NOSYSTEM": "1"}
            root = Path(tmp)
            topic = root / "topic"

            def git(*args, cwd=root):
                return subprocess.check_output(["git", *args], cwd=cwd, env=env,
                                               text=True, stderr=subprocess.DEVNULL).strip()

            git("init", "-q", "-b", "main")
            git("config", "user.name", "Fixture")
            git("config", "user.email", "fixture@example.invalid")
            git("commit", "-qm", "root", "--allow-empty")
            git("switch", "-qc", "side")
            (root / "side").write_text("side")
            git("add", "--", "side")
            git("commit", "-qm", "side")
            git("switch", "-q", "main")
            git("commit", "-qm", "base", "--allow-empty")
            base = git("rev-parse", "main")
            git("worktree", "add", "-qb", "feat/shelf", str(topic), "main")
            git("merge", "--no-commit", "--no-ff", "side", cwd=topic)
            state = Path(git("rev-parse", "--absolute-git-dir", cwd=topic))
            paths = [state / name for name in ("HEAD", "index", "MERGE_HEAD", "MERGE_MSG")]
            before = [file.read_bytes() for file in paths]
            out = subprocess.run(["bash", str(READY), "test: refuse pending merge"],
                                 cwd=topic, env=env, capture_output=True, text=True)
            self.assertNotEqual(out.returncode, 0)
            self.assertIn("operation in progress", out.stderr)
            self.assertEqual(before, [file.read_bytes() for file in paths])
            self.assertEqual(git("rev-parse", "HEAD", cwd=topic), base)
            self.assertEqual(git("rev-parse", "main"), base)
