"""Publish one audited topic or verify a run from the default branch. Never merge."""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

REPO = "dangjase/whats-in-my-fridge"
REPO_ID = 1514606274
ACTIONS = 15368
VERIFY = "fridge-verify"
POLICY = "fridge-policy"


class Blocked(Exception):
    pass


def require(condition, message):
    if not condition:
        raise Blocked(message)


def api(path, payload=None):
    args = ["gh", "api", "--hostname", "github.com", "repos/" + REPO + path]
    if payload is not None:
        args += ["-X", "POST", "--input", "-"]
    out = subprocess.run(args, input=json.dumps(payload) if payload else None,
                         text=True, capture_output=True, timeout=45)
    require(out.returncode == 0, "GitHub API unavailable or permission denied")
    return json.loads(out.stdout)


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def destination():
    repo = api("")
    require(repo["id"] == REPO_ID and repo["full_name"] == REPO
            and repo["private"] is False and repo["visibility"] == "public"
            and repo["default_branch"] == "main" and not repo["archived"]
            and repo["allow_auto_merge"] is False, "wrong target or merge settings")
    policy = api("/branches/main/protection")
    checks = policy["required_status_checks"]
    require(policy["enforce_admins"]["enabled"] is True
            and policy["allow_force_pushes"]["enabled"] is False
            and policy["allow_deletions"]["enabled"] is False
            and policy["required_conversation_resolution"]["enabled"] is True
            and isinstance(policy["required_pull_request_reviews"], dict)
            and checks["strict"] is True
            and all({"context": name, "app_id": ACTIONS} in checks["checks"]
                    for name in (VERIFY, POLICY)), "missing main protection")
    return api("/git/ref/heads/main")["object"]["sha"]


def submit(branch):
    require(re.fullmatch(r"(?:feat|fix|ci|chore|docs|revert)/[a-z0-9-]+", branch),
            "expected a topic branch")
    base = destination()
    head = git("rev-parse", "--verify", f"refs/heads/{branch}^{{commit}}")
    require(git("rev-list", "--parents", "-1", head) == f"{head} {base}",
            "publish one audited change on current main")
    addresses = git("show", "-s", "--format=%ae%n%ce", head).splitlines()
    require(len(addresses) == 2 and all(re.fullmatch(
        r"[0-9]+\+[A-Za-z0-9-]+@users\.noreply\.github\.com", a) for a in addresses),
        "use GitHub ID-based noreply metadata")
    git("diff", "--check", base, head)
    url = f"https://github.com/{REPO}.git"
    require(git("ls-remote", "--get-url", url) == url, "unexpected URL rewrite")
    git("-c", "push.followTags=false", "push", "--no-recurse-submodules",
        url, f"{head}:refs/heads/{branch}")
    prs = api(f"/pulls?state=open&base=main&head={REPO.split('/')[0]}:{branch}")
    if not prs:
        prs = [api("/pulls", {"base": "main", "head": branch,
                   "title": git("show", "-s", "--format=%s", head),
                   "body": "Independent QA and owner review required on the current head."})]
    require(len(prs) == 1 and prs[0]["head"]["sha"] == head, "topic moved")
    print(prs[0]["html_url"])


def policy_files(sha):
    # Only Git metadata. Never execute a submitted script or download run artifacts.
    tree = api(f"/git/trees/{sha}?recursive=1")
    require(tree["truncated"] is False, "incomplete tree")
    return {entry["path"]: (entry["mode"], entry["sha"]) for entry in tree["tree"]
            if entry["path"].startswith((".github/workflows/", "tools/ci/"))}


def verify(run, trusted):
    head = run["head_sha"]
    require(run["event"] == "pull_request" and run["path"] == ".github/workflows/verify.yml"
            and run["head_repository"]["id"] == REPO_ID and run["repository"]["id"] == REPO_ID
            and run["status"] == "completed" and run["conclusion"] == "success",
            "unexpected run or CI failure")
    require([p["sha"] for p in api(f"/commits/{head}")["parents"]] == [trusted],
            "topic must be one commit on current main")
    current = policy_files(trusted)
    require(".github/workflows/verify.yml" in current and "tools/ci/check.sh" in current
            and current == policy_files(head), "CI changes need separate maintainer review")
    jobs = api(f"/actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs")
    require(jobs["total_count"] == len(jobs["jobs"]) == 1
            and jobs["jobs"][0]["name"] == VERIFY
            and jobs["jobs"][0]["conclusion"] == "success", "job did not pass")
    latest = api(f"/actions/runs/{run['id']}")
    require(latest["run_attempt"] == run["run_attempt"] and latest["head_sha"] == head
            and latest["status"] == "completed" and latest["conclusion"] == "success",
            "run superseded")
    require(api("/git/ref/heads/main")["object"]["sha"] == trusted, "base changed")


def attest(event, trusted):
    run = event["workflow_run"]
    head = run["head_sha"]
    require(event["repository"]["id"] == REPO_ID and re.fullmatch("[0-9a-f]{40}", head)
            and re.fullmatch("[0-9a-f]{40}", trusted), "invalid event")
    result = {"name": POLICY, "head_sha": head, "status": "completed",
              "external_id": f"{trusted}:{head}:{run['id']}:{run['run_attempt']}"}
    try:
        verify(run, trusted)
    except Blocked:
        api("/check-runs", dict(result, conclusion="failure"))
        raise
    api("/check-runs", dict(result, conclusion="success"))


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["attest"] and os.getenv("GITHUB_EVENT_NAME") == "workflow_run":
            attest(json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text()), os.environ["GITHUB_SHA"])
        elif len(sys.argv) == 3 and sys.argv[1] == "submit":
            submit(sys.argv[2])
        else:
            raise Blocked("expected submit <topic> or a trusted workflow_run event")
    except Blocked as exc:
        sys.exit(f"Blocked: {exc}")
    except (KeyError, TypeError, ValueError, OSError, subprocess.SubprocessError):
        sys.exit("Blocked: incomplete evidence or failed operation")
