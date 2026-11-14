"""Namespaced host adapter. Original Flask routes/templates remain available."""
import os
import sys
from pathlib import Path
import re
from flask import jsonify, request
from werkzeug.middleware.dispatcher import DispatcherMiddleware
from werkzeug.wrappers import Response

ROOT = Path(__file__).resolve().parent
for stream in (sys.stdout, sys.stderr):
    if hasattr(stream, "reconfigure"): stream.reconfigure(encoding="utf-8", errors="replace")
try:
    from dotenv import load_dotenv
    load_dotenv(ROOT / ".env")
except ImportError:
    pass
for source, target in (("ELECTRICITY_LLM_API_KEY", "OPENAI_API_KEY"), ("ELECTRICITY_LLM_BASE_URL", "OPENAI_BASE_URL"), ("ELECTRICITY_LLM_MODEL", "OPENAI_MODEL")):
    if os.getenv(source): os.environ[target] = os.environ[source]

from server import app, _load_questions  # noqa: E402
from modules import physics_engine  # noqa: E402

PREFIX = "/api/electricity/backend"
ROOT_URL = re.compile(r'''(["'`])/(?!/|api/electricity/backend(?:/|["'`]))(?=(?:api/|static/|cache/|q/|question_image/|study(?:[/ ?"'`])|expert_review(?:[/?"'`])|[?"'`]))''')


@app.get("/health")
def health():
    try:
        sample = physics_engine.simulate([
            {"type": "V", "id": "1", "nodes": ["a", "0"], "value": 12},
            {"type": "R", "id": "1", "nodes": ["a", "0"], "value": 10},
        ])
        return jsonify(ok=True, module="electricity", schemaVersion=1,
                       solver=physics_engine.ACTIVE_SOLVER, testCurrent=sample["summary"]["I_main"],
                       llmEnabled=os.getenv("ENABLE_LLM_DIAGNOSIS", "0") == "1",
                       diffusionEnabled=os.getenv("ENABLE_DIFFUSION_COUNTERFACTUALS", "0") == "1")
    except Exception:
        return jsonify(ok=False, error="Electricity solver unavailable; run check-modules.ps1"), 503


@app.get("/catalog")
def catalog():
    questions = _load_questions()
    if isinstance(questions, dict): questions = questions.values()
    return jsonify(questions=[{"id": q["id"], "title": q.get("title", q["id"])} for q in questions])


@app.after_request
def adapt_response(response):
    # Windows MIME registry may classify .js as text/plain. Normalize before adapting.
    if request.path.startswith("/static/") and request.path.endswith(".js"):
        response.mimetype = "application/javascript"
    if request.path.startswith("/static/") and request.path.endswith(".css"):
        response.mimetype = "text/css"
    if response.status_code in (301, 302, 303, 307, 308):
        location = response.headers.get("Location", "")
        if location.startswith("/") and not location.startswith(PREFIX + "/"):
            response.headers["Location"] = PREFIX + location
    if response.mimetype not in ("text/html", "application/javascript", "text/javascript", "application/json", "text/css"):
        return response
    response.direct_passthrough = False
    text = ROOT_URL.sub(lambda m: m.group(1) + PREFIX + "/", response.get_data(as_text=True))
    if response.mimetype == "text/html":
        # An iframe isolates the legacy CSS; this stylesheet only harmonizes visual tokens.
        assets = f'<link rel="stylesheet" href="{PREFIX}/static/studio-adapter.css"><script src="{PREFIX}/static/studio-adapter.js"></script>'
        text = text.replace("</head>", assets + "</head>")
    response.set_data(text)
    response.headers.pop("ETag", None)
    response.headers["Cache-Control"] = "no-store"
    return response


application = DispatcherMiddleware(Response("Not found", status=404), {PREFIX: app})

if __name__ == "__main__":
    os.chdir(ROOT)
    host, port = os.getenv("ELECTRICITY_HOST", "127.0.0.1"), int(os.getenv("ELECTRICITY_PORT", "5102"))
    try:
        from waitress import serve
        serve(application, host=host, port=port, threads=8)
    except ImportError:
        from werkzeug.serving import run_simple
        run_simple(host, port, application, threaded=True, use_reloader=False, use_debugger=False)
