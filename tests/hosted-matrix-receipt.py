"""Read just this Actions attempt. A missing job can briefly lag its dependency."""
import json
import os
import subprocess
import time

NAME = "shared-editor-proof"
EXPECTED = [(NAME, "completed", "skipped")]


def confirm(read, wait=time.sleep):
    for delay in (0, 2, 5, 10, 20):
        if delay:
            wait(delay)
        data = read()
        jobs = data["jobs"]
        if not isinstance(jobs, list) or type(data["total_count"]) is not int or data["total_count"] != len(jobs):
            raise ValueError("incomplete current-attempt job list")
        rows = [(j["name"], j["status"], j["conclusion"]) for j in jobs if j["name"].startswith(NAME)]
        if rows:
            if rows != EXPECTED:
                raise ValueError(f"unexpected matrix evidence: {rows}")
            return rows
    raise ValueError("missing shared-editor-proof record in this attempt")


def self_test():
    good = dict(name=NAME, status="completed", conclusion="skipped")
    def listing(*jobs):
        return dict(jobs=list(jobs), total_count=len(jobs))
    sleeps = []
    sequence = iter([listing(), listing(), listing(good)])
    assert confirm(lambda: next(sequence), sleeps.append) == EXPECTED
    assert sleeps == [2, 5]
    for bad in (listing(), listing(good, good), listing(dict(good, conclusion="success")),
                listing(dict(good, status="queued")), listing(dict(good, name=NAME + " (linux)")),
                dict(listing(good), total_count=2)):
        sleeps = []
        try:
            confirm(lambda: bad, sleeps.append)
        except ValueError:
            assert sleeps == ([] if bad["jobs"] else [2, 5, 10, 20])
        else:
            raise AssertionError("unexpected acceptance")
    print("Delayed and invalid job records checked")


if __name__ == "__main__":
    self_test()
    path = (f"repos/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{os.environ['GITHUB_RUN_ID']}"
            f"/attempts/{os.environ['GITHUB_RUN_ATTEMPT']}/jobs?per_page=100")
    def current_attempt():
        return json.loads(subprocess.check_output(["gh", "api", path], timeout=30))
    print("Hosted matrix job record:", confirm(current_attempt))
