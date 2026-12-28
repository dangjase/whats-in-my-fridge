"""Offline API fixtures. The only permitted check write targets the exact head."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import factory as f

BASE = "a" * 40
HEAD = "b" * 40


class PolicyTests(unittest.TestCase):
    def setUp(self):
        self.repo = dict(id=f.REPO_ID, full_name=f.REPO, private=False, visibility="public",
                         default_branch="main", archived=False, allow_auto_merge=False)
        self.protection = dict(
            enforce_admins=dict(enabled=True), allow_force_pushes=dict(enabled=False),
            allow_deletions=dict(enabled=False), required_conversation_resolution=dict(enabled=True),
            required_pull_request_reviews={}, required_status_checks=dict(strict=True,
                checks=[dict(context=name, app_id=f.ACTIONS) for name in [f.VERIFY, f.POLICY]]))
        self.run = dict(id=7, event="pull_request", path=".github/workflows/verify.yml",
                        head_sha=HEAD, head_repository=self.repo, repository=self.repo,
                        status="completed", conclusion="success", run_attempt=1)
        self.event = dict(workflow_run=self.run, repository=self.repo)
        tree = dict(truncated=False, tree=[
            dict(path=path, mode="100644", sha="c" * 40)
            for path in (".github/workflows/verify.yml", ".github/workflows/policy.yml",
                         "tools/ci/check.sh", "tools/ci/factory.py")])
        self.routes = {
            "": self.repo, "/branches/main/protection": self.protection,
            "/git/ref/heads/main": dict(object=dict(sha=BASE)),
            f"/commits/{HEAD}": dict(parents=[dict(sha=BASE)]),
            f"/git/trees/{BASE}?recursive=1": tree,
            f"/git/trees/{HEAD}?recursive=1": deepcopy(tree),
            "/actions/runs/7/attempts/1/jobs": dict(total_count=1,
                jobs=[dict(name=f.VERIFY, conclusion="success")]),
            "/actions/runs/7": deepcopy(self.run),
        }
        self.writes = []
        mock = patch.object(f, "api", side_effect=self.request)
        mock.start()
        self.addCleanup(mock.stop)

    def request(self, path, body=None):
        if body is None:
            return self.routes[path]
        self.assertEqual(path, "/check-runs")
        self.assertEqual(body["head_sha"], HEAD)
        self.assertEqual(body["name"], f.POLICY)
        self.writes.append(body["conclusion"])

    def denied(self):
        self.writes.clear()
        with self.assertRaises(f.Blocked):
            f.attest(self.event, BASE)
        self.assertEqual(self.writes, ["failure"])

    def test_success_only_writes_check(self):
        self.assertEqual(f.destination(), BASE)
        f.attest(self.event, BASE)
        self.assertEqual(self.writes, ["success"])

    def test_wrong_target_or_auto_merge(self):
        for key, value in [("private", True), ("id", 99), ("allow_auto_merge", True),
                           ("full_name", "other/example"), ("visibility", "private")]:
            with patch.dict(self.repo, {key: value}), self.assertRaises(f.Blocked):
                f.destination()
        self.assertFalse(self.writes)

    def test_required_check_sources(self):
        for check in self.protection["required_status_checks"]["checks"]:
            with patch.dict(check, app_id=1), self.assertRaises(f.Blocked):
                f.destination()

    def test_tampered_policy(self):
        tree = self.routes[f"/git/trees/{HEAD}?recursive=1"]
        for row in tree["tree"]:
            with patch.dict(row, sha="f" * 40):
                self.denied()
        tree["truncated"] = True
        self.denied()

    def test_stale_main(self):
        self.routes["/git/ref/heads/main"]["object"]["sha"] = "c" * 40
        self.denied()

    def test_wrong_parent(self):
        self.routes[f"/commits/{HEAD}"]["parents"] = []
        self.denied()

    def test_stale_run(self):
        for key, value in [("run_attempt", 2), ("head_sha", BASE), ("conclusion", "failure")]:
            with patch.dict(self.routes["/actions/runs/7"], {key: value}):
                self.denied()

    def test_failure_or_skipped_job(self):
        for value in ["failure", "skipped", "neutral", "cancelled", None]:
            with patch.dict(self.run, conclusion=value):
                self.denied()
            with patch.dict(self.routes["/actions/runs/7/attempts/1/jobs"]["jobs"][0],
                            conclusion=value):
                self.denied()

    def test_wrong_origin(self):
        for key, value in [("event", "push"), ("head_repository", dict(id=99)),
                           ("path", ".github/workflows/other.yml")]:
            with patch.dict(self.run, {key: value}):
                self.denied()

    def test_no_trunk_push(self):
        with self.assertRaises(f.Blocked):
            f.submit("main")
        self.assertFalse(self.writes)

    def test_personal_commit_metadata(self):
        with patch.object(f, "git", side_effect=[HEAD, f"{HEAD} {BASE}",
                          "1+fixture@users.noreply.github.com\nfixture@example.invalid"]):
            with self.assertRaisesRegex(f.Blocked, "noreply"):
                f.submit("feat/example")
        self.assertFalse(self.writes)
