"""Offline integration checks; writes only temporary files, never calls LLM/image AI."""
import os
os.environ["ENABLE_LLM_DIAGNOSIS"] = "0"
os.environ["ENABLE_DIFFUSION_COUNTERFACTUALS"] = "0"
os.environ["ENABLE_DIFFUSION_STYLING"] = "0"
os.environ["ELECTRICITY_SOLVER"] = "nodal"
import json
from pathlib import Path
import tempfile
import time
from unittest.mock import patch
from werkzeug.test import Client
from werkzeug.wrappers import Response
import run
import server
from modules.nodal_solver import simulate


def main():
    prefix = run.PREFIX
    client = Client(run.application, Response)
    with tempfile.TemporaryDirectory() as folder, patch("openai.OpenAI", side_effect=AssertionError("AI calls forbidden in checks"), create=True):
        temporary = Path(folder)
        for key in ("EVENT_LOG_PATH", "CASE_LOG_PATH", "PARTICIPANTS_CSV", "TEST_SCORES_CSV", "QUESTIONNAIRE_CSV", "EXPERT_RATINGS_CSV"):
            setattr(server, key, temporary / Path(getattr(server, key)).name)
        server.CACHE_DIR = temporary / "cache"
        server.CACHE_DIR.mkdir()
        assert client.get(prefix + "/health").json["ok"]
        assert len(client.get(prefix + "/catalog").json["questions"]) == 4
        script = client.get(prefix + "/static/circuit.js")
        assert script.mimetype == "application/javascript"
        assert b'fetch("/api/electricity/backend/api/simulate"' in script.data
        assert b'fetch("/api/simulate"' not in script.data
        for route in ("/", "/study", "/study/test/pretest", "/study/test/posttest", "/study/questionnaire", "/expert_review"):
            response = client.get(prefix + route, follow_redirects=True)
            assert response.status_code == 200, (route, response.status_code)
        for qid, q in server.QUESTIONS.items():
            assert (run.ROOT / (q.get("reference_image") or q["image"])).is_file(), qid
            page = client.get(prefix + "/q/" + qid)
            assert page.status_code == 200
            assert (prefix + "/static/circuit.js").encode() in page.data
            assert client.get(prefix + "/question_image/" + qid).status_code == 200
            for closed in (False, True):
                overrides = {q["switch_id"]: closed} if q.get("switch_id") else {}
                response = client.post(prefix + "/api/simulate", json={"qid": qid, "overrides": overrides})
                assert response.status_code == 200, (qid, response.data)
                physics = response.json
                assert "elements" in physics and all(e["power"] >= -1e-6 for key, e in physics["elements"].items() if not key.startswith("V_"))
            for option in q["options"]:
                response = client.post(prefix + "/api/answer", json={"qid": qid, "choice": option["key"]})
                assert response.status_code == 200, (qid, response.data)
                assert response.json["correct"] == option["correct"]
            wrong = next(o["key"] for o in q["options"] if not o["correct"])
            followup = client.post(prefix + "/api/generate_followup", json={"qid": qid, "choice": wrong, "strategy": "param_explore"})
            assert followup.status_code == 200 and followup.json["exercise"], (qid, followup.data)
        components = [{"type": "V", "id": "1", "nodes": ["a", "0"], "value": 12}, {"type": "R", "id": "A", "nodes": ["a", "b"], "value": 10}, {"type": "R", "id": "B", "nodes": ["b", "0"], "value": 10}]
        result = simulate(components)
        assert abs(result["node_voltages"]["b"] - 6) < 1e-6
        assert abs(result["elements"]["R_A"]["power"] - 3.6) < 1e-6
        option = next(o["key"] for o in server.QUESTIONS["q29"]["options"] if not o["correct"])
        task = client.post(prefix + "/api/counterfactual", json={"qid": "q29", "choice": option, "mode": "programmatic"}).json
        task_id = task.get("task_id")
        for _ in range(300):
            if task.get("status") in ("done", "error"): break
            time.sleep(0.1)
            task = client.get(prefix + "/api/counterfactual_status/" + task_id).json
        assert task.get("status") == "done", task
        assert task["gif_url"].startswith(prefix + "/cache/")
        assert client.get(task["gif_url"]).status_code == 200
        assert client.get(prefix + "/cache/../../server.py").status_code == 404
        print("Electricity offline checks passed: 4 questions, both switch states, all answer options, local followups, generated programmatic GIF, image paths, study/test/questionnaire/expert pages, solver reference and namespace. No AI requests.")


if __name__ == "__main__": main()
