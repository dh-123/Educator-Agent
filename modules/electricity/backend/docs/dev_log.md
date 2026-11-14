# Dev Log - CircuTutor Study Workflow
> Created: 2026-07-27 | Last updated: 2026-07-29
> Linked implementation guide: N/A - implemented from the user's requested experiment-chain gaps.
> This file is append-only for study workflow changes.

## Project Overview
| Item | Detail |
|------|--------|
| Research direction | CircuTutor controlled pilot study data collection |
| Implementation strategy | Extend existing Flask app |
| Framework | Flask + vanilla JS |
| Study tasks | q2, q25, q26, q29 |

## Implementation Progress

| Module | File | Status | Completed | Notes |
|--------|------|--------|-----------|-------|
| Study config | data/study/study_config.json | Done | 2026-07-27 | Four learning tasks, pre/post/transfer tests, questionnaire items |
| Study backend | server.py | Done | 2026-07-27 | Study routes, canonical pid/sid/condition, CSV write APIs |
| Study pages | templates/study.html, templates/test.html, templates/questionnaire.html | Done | 2026-07-27 | Dashboard, tests, questionnaire |
| Learning UI | templates/simulation.html, static/circuit.js | Done | 2026-07-27 | Control mode, retry definition, Paas capture, next-task links |
| Study JS | static/study.js | Done | 2026-07-27 | Form submission for profile/tests/questionnaire |
| Export | scripts/export_study_results.py | Done | 2026-07-27 | Derived participant metrics and Table 2/3 summaries |
| Docs | data/experiment_tables/README.md | Done | 2026-07-27 | Workflow and retry definitions |

## Dev Log

### 2026-07-27 - Study workflow completed
- Completed: Added controlled-study dashboard, control/experimental condition behavior, up-to-three main-task attempts, Paas-after-task capture, pre/post/transfer tests, questionnaire collection, and summary export script.
- Issues: The environment's apply_patch helper is blocked by unprivileged namespace restrictions, so controlled Python file writes were used after the patch tool failed.
- Validation: `python3 -m py_compile server.py scripts/export_study_results.py`, `node --check static/circuit.js`, `node --check static/study.js`, Flask test-client smoke test, and `python3 scripts/export_study_results.py` passed.

### 2026-07-29 - Expert-review UI added
- Completed: Added `/expert_review` UI for phy01/phy02/phy03, single-case expert rating save API, and `scripts/export_expert_review_results.py` for expert-summary, completion, and agreement tables.
- Files: `server.py`, `templates/expert_review.html`, `scripts/export_expert_review_results.py`, `outputs/expert_review/*`.
- Validation: `python3 -m py_compile server.py scripts/export_expert_review_results.py`; Flask test-client GET `/expert_review?expert_id=phy01`; temporary-file POST smoke test for `/api/expert_review/rating`; `python3 scripts/export_expert_review_results.py`.

### 2026-07-29 - Expert-review results added to manuscript
- Completed: Updated `scripts/export_expert_review_results.py` so `remedial_relevance` is summarized only for cases with generated follow-up exercises; refreshed expert-review summary, completion, and agreement CSVs.
- Completed: Added the three-expert rating table and interpretation text to `my paper/sigconf.tex`.
- Validation: `python3 -m py_compile scripts/export_expert_review_results.py` passed; `python3 scripts/export_expert_review_results.py` regenerated outputs. LaTeX PDF compilation could not run because `pdflatex` is not installed in the environment.

## Known Issues
- Formal ANCOVA and mixed-effects models are not computed by the stdlib export script; use the exported CSVs for final R/statsmodels analysis before filling paper p-values.
- Existing historical logs are included in the current derived output; archive or clear `data/logs/` before the real study if a clean dataset is required.

## How to Run

### Start the web app
```bash
python3 -c "from server import app, CACHE_DIR; CACHE_DIR.mkdir(parents=True, exist_ok=True); app.run(host='0.0.0.0', port=5000, debug=False, use_reloader=False)"
```
- Opens the Flask app on port 5000.
- Study dashboard: `http://<host>:5000/study`.
- Use `condition=control` or `condition=experimental` to force a group; otherwise `/study` assigns one in the canonical redirected URL.

### Run a study session
```text
/study?pid=<participant_id>&sid=<study_session_id>&condition=<control|experimental>
```
- Complete profile, pre-test, four learning tasks (`q2`, `q25`, `q26`, `q29`), post-test, transfer test, and questionnaire.
- The same `sid` is carried through all links.

### Export analysis tables
```bash
python3 scripts/export_study_results.py
```
- Reads `data/logs/experiment_events.jsonl` and CSV tables under `data/experiment_tables/`.
- Writes `outputs/study_analysis/task_level_metrics.csv`, `participant_metrics.csv`, `table2_summary.csv`, `table3_summary.csv`, and `analysis_notes.txt`.

### Run expert review
```text
/expert_review?expert_id=phy01
/expert_review?expert_id=phy02
/expert_review?expert_id=phy03
```
- Experts review the 24 selected cases and save 1-5 ratings into `data/experiment_tables/expert_ratings.csv`.
- After all experts finish, run `python3 scripts/export_expert_review_results.py` to write expert summary tables under `outputs/expert_review/`. The export reports `remedial_relevance` only for cases with generated follow-up exercises.
