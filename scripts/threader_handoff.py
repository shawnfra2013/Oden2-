"""Private state for one supervised source job; never dispatches or grants access.

The trusted operator supplies a private SQLite connection and calls each
role's method only after checking its authority and evidence. This store
correlates results; it does not authenticate a remote verifier or send pings.
"""
import json
import re

from scripts.odin_task_contract import HEX_SHA, evaluate_contract, validate_contract


def _encoded(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


class Handoff:
    def __init__(self, db):
        self.db = db
        with db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS threader_jobs("
                "id TEXT PRIMARY KEY, contract TEXT NOT NULL, phase TEXT NOT NULL,"
                "head TEXT, observation TEXT, evidence TEXT)"
            )

    def _row(self, job_id):
        if not isinstance(job_id, str) or re.fullmatch(r"[a-f0-9]{32}", job_id) is None:
            raise ValueError("Invalid job ID")
        return self.db.execute(
            "SELECT contract,phase,head,observation,evidence FROM threader_jobs WHERE id=?",
            (job_id,),
        ).fetchone()

    @staticmethod
    def _receipt(job_id, row):
        if row is None:
            raise ValueError("Unknown job")
        _, phase, head, _, evidence = row
        return {"job_id": job_id, "phase": phase, "head_sha": head,
                "evidence": json.loads(evidence) if evidence else None}

    def read(self, job_id):
        return self._receipt(job_id, self._row(job_id))

    def plan(self, job_id, contract):
        selected = _encoded(validate_contract(contract))
        with self.db:
            self._row(job_id)
            self.db.execute(
                "INSERT INTO threader_jobs(id,contract,phase) VALUES(?,?,'PLANNED')"
                " ON CONFLICT(id) DO NOTHING", (job_id, selected),
            )
            row = self._row(job_id)
            if row[0] != selected:
                raise ValueError("Job was already planned with a different contract")
            return self._receipt(job_id, row)

    def claim(self, job_id):
        self.read(job_id)
        with self.db:
            return self.db.execute(
                "UPDATE threader_jobs SET phase='BUILDING' WHERE id=? AND phase='PLANNED'",
                (job_id,),
            ).rowcount == 1

    def block(self, job_id):
        self.read(job_id)
        with self.db:
            changed = self.db.execute(
                "UPDATE threader_jobs SET phase='BLOCKED' WHERE id=? AND phase='BUILDING'",
                (job_id,),
            ).rowcount
            if not changed and self.read(job_id)["phase"] != "BLOCKED":
                raise ValueError("Only a claimed build can be blocked")
            return self.read(job_id)

    def built(self, job_id, head_sha):
        row = self._row(job_id)
        if (not row or not isinstance(head_sha, str) or not HEX_SHA.fullmatch(head_sha)
                or head_sha == json.loads(row[0])["base_sha"]):
            raise ValueError("Build must report a distinct exact head")
        with self.db:
            changed = self.db.execute(
                "UPDATE threader_jobs SET phase='VERIFYING',head=? "
                "WHERE id=? AND phase='BUILDING'", (head_sha, job_id),
            ).rowcount
            receipt = self.read(job_id)
            if not changed and receipt["head_sha"] != head_sha:
                raise ValueError("No matching claimed build")
            return receipt

    def verify(self, job_id, observed):
        row = self._row(job_id)
        if (not row or row[1] not in ("VERIFYING", "PASS", "FAIL")
                or not isinstance(observed, dict) or observed.get("head_sha") != row[2]):
            raise ValueError("Verifier did not observe the exact submitted build")
        proof = evaluate_contract(json.loads(row[0]), observed)
        encoded = _encoded(observed)
        with self.db:
            self.db.execute(
                "UPDATE threader_jobs SET phase=?,observation=?,evidence=? "
                "WHERE id=? AND phase='VERIFYING' AND head=?",
                (proof["status"], encoded, _encoded(proof), job_id, row[2]),
            )
            saved = self._row(job_id)
            if saved[3] != encoded:
                raise ValueError("A different terminal receipt already exists")
            return self._receipt(job_id, saved)
