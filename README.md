<p align="center">
  <img src="https://www.buildathon.studio1hq.com/brand-kit/readme-banner.jpg" alt="Studio1 Buildathon 2026" width="100%">
</p>

# MistakeMap

**Studio1 Buildathon 2026 · PS-03: Adaptive Tutoring from Past Mistakes**

> A tutor that remembers why you got it wrong.

MistakeMap is an adaptive tutoring workspace for exam preparation. When a student answers a question incorrectly, MistakeMap proposes the misconception behind the error, lets the student confirm or correct it, stores that confirmed context for that student, and uses it to shape later adaptive practice. After two distinct qualifying correct attempts, the misconception is marked mastered and stops being the active focus.

The application is built with **React + Vite**, a **Spring Boot / Java** backend, **PostgreSQL**, and **Geniffy** as a server-side memory layer. Geniffy stores and recalls confirmed-misconception memory; PostgreSQL remains the source of truth for application state.

**Quick links:** [Repository](https://github.com/supreme-learner/MistakeMap) · [PS-03 problem statement](https://www.buildathon.studio1hq.com/problem-statements) · [Geniffy](https://geniffy.com) · [Buildathon 2026](https://www.buildathon.studio1hq.com)

## Demo

| Deliverable | Status |
| --- | --- |
| Live demo | **Not yet available.** |
| Demo video | **Not yet available.** |
| Slides PDF | **Not yet available.** Editable 7-slide deck: [`submission/MistakeMap-Buildathon-2026.pptx`](submission/MistakeMap-Buildathon-2026.pptx) |
| Source code | [github.com/supreme-learner/MistakeMap](https://github.com/supreme-learner/MistakeMap) |
| Product screenshots | Not included in the repository. The deck uses labelled native PowerPoint diagrams and does not present them as product screenshots. |


The intended demo story is the PS-03 fractions example, implemented as a generic confirmed-misconception workflow:

1. A student answers a fractions question incorrectly.
2. MistakeMap grades the answer deterministically and proposes the denominator-addition misconception.
3. The student confirms the proposed key, or corrects it to another catalog key.
4. The confirmation is stored in PostgreSQL and a Geniffy memory write is attempted; the write is tracked with bounded retries.
5. Later adaptive practice recalls the student's memory context and ranks an eligible follow-up question around the confirmed misconception.
6. After two distinct qualifying correct attempts, mastery moves from `IN_PROGRESS` to `MASTERED`.

The local demo uses synthetic seeded accounts: `demo_student_1`, `demo_student_2`, and `demo_teacher`. Demo sign-in is username-only and is not production authentication.

See [Run locally](#run-locally) for startup steps, including the offline Geniffy stub for a reproducible local confirmation-to-adaptive demo.

## The problem

PS-03 describes a gap that persists from school through competitive-exam preparation:

- Coaching apps and mock tests track **marks**, not misunderstanding.
- Every new AI chat starts from zero, so the reason for an earlier error is lost.
- Students repeat the same mistake for months because the underlying misconception is never named or carried forward.
- A teacher with a batch of 60 students cannot manually follow every student's individual gaps.

The problem statement asks for a tutor that saves each wrong answer with the misconception behind it, plans the next session around those misconceptions, retires a mistake once the student gets it right a few times, gives teachers a view of the most common mistakes across a batch, and works in Bengali or English.

MistakeMap is our answer to that brief. The problem framing comes from the official PS-03 statement; this repository does not claim user-research metrics or measured learning gains.

## What we built

### Student experience

- **Demo session and role-aware workspace** — seeded student and teacher accounts, username-only demo login, session logout, and role-specific dashboards.
- **Curated question practice** — seeded JEE Advanced and ISI B.Stat questions across topics including Arithmetic, Algebra, Geometry, Probability, Combinatorics, and Logic, plus teacher-created questions and AI-adapted variants.
- **Attempt submission** — answer, reasoning, confidence, and time taken; deterministic answer grading and an idempotency key for safe retries.
- **Misconception confirmation** — for an incorrect answer, the backend proposes a catalog misconception; the student can confirm it or replace it with another known catalog key.
- **Adaptive practice** — eligible questions are ranked using the student's recalled Geniffy memory, locally confirmed misconception signals, and optional shared-syllabus context. Questions already answered correctly by that student are excluded from adaptive selection.
- **Memory briefing** — an authenticated student can request their own bounded Geniffy briefing from `GET /api/v1/memory/briefing`.
- **Mastery progress** — a student-facing mastery card tracks confirmed misconceptions and `IN_PROGRESS` → `MASTERED` progress after two distinct qualifying correct attempts submitted after the earliest confirmation. There is no mastery decay.
- **Personal dashboard** — course progress, personal performance history, recent attempts, confirmed misconceptions, and profile/course selection.

### Teacher experience

- **Course management** — create and edit owned courses with schedule, exam details, topics, duration, and Markdown notes; assign a student to a course.
- **Question management** — create exact-answer or four-option MCQ questions in an owned course, assign restricted questions to courses, and list course questions.
- **AI-adapted variants** — teachers can request a new restricted question variant for a subscribed student using an OpenAI-compatible endpoint and the student's recent performance context. This requires `AI_API_KEY`; a blank key disables the AI calls.
- **Read-only misconception analytics** — confirmed misconceptions aggregated across the teacher's owned courses and public-catalog questions, filterable by topic and exam.
- **Student oversight** — student roster, per-student performance views, top-student overview, and rankings, scoped to courses the teacher owns.

### Memory, persistence, and safety

- **Local source of truth** — PostgreSQL with 15 Flyway migrations (`V1`–`V15`). Geniffy is not used to store questions or to replace application state.
- **Geniffy sync tracking** — confirmed misconceptions are written to Geniffy with a stable `external_id`, a persisted sync row, and bounded retries (maximum five attempts).
- **Graceful degradation** — if Geniffy recall is unavailable, adaptive selection continues with local confirmed signals. If Geniffy writes fail, local confirmation remains authoritative and retry status is persisted.
- **Visibility and scoping** — public-catalog questions are available to students; restricted teacher/AI questions require a matching owned course and, when set, a matching target student. Teacher analytics include only records visible to that teacher; students see their own attempts, performance, and derived memory space.
- **Server-side secrets** — Geniffy and AI keys are read from backend environment variables. React never calls Geniffy and never receives the Geniffy key.


### Current limitations and deferred items

- Live Geniffy save-and-recall has **not been verified** against a real Geniffy account. The code has mocked-contract tests, integration tests, and an offline local stub, but live provider behavior remains to be validated.
- Live AI-provider calls were not verified in this validation pass.
- There is no live deployment, public demo URL, demo video, or exported slides PDF yet.
- The UI is English-only; spoken practice and Bengali localization from the PS-03 stretch description are not implemented.
- `GeniffyClient.forgetSpace` exists and is contract-tested, but no "Forget me" API route is exposed yet. Memory correction/deletion from the UI is deferred.
- Demo authentication uses synthetic accounts and `HttpSession`; it is not suitable for production.

## How MistakeMap uses Geniffy

Geniffy is integrated entirely on the server in Java. The browser calls MistakeMap's backend, and only the backend calls Geniffy.

| Concern | Implementation |
| --- | --- |
| HTTP client | [`GeniffyClient.java`](backend/src/main/java/com/mistakemap/geniffy/GeniffyClient.java) sends `POST /v1/memories`, `POST /v1/briefing`, and `DELETE /v1/spaces/{space}` with bearer auth and the `X-Geniffy-Space` header. |
| Space isolation | [`GeniffySpaceResolver.java`](backend/src/main/java/com/mistakemap/geniffy/GeniffySpaceResolver.java) derives one space per student as `student_<internal user id>`. The space never comes from a browser request. |
| Save a memory | On confirmation, [`AttemptService.confirmAnalysis`](backend/src/main/java/com/mistakemap/attempt/AttemptService.java) registers a local sync row and triggers [`GeniffyMemoryService.saveConfirmedMisconception`](backend/src/main/java/com/mistakemap/geniffy/GeniffyMemoryService.java) after transaction commit. |
| Memory payload | The saved text contains the confirmed misconception key, label, description, question external key, exam, topic, subtopic, and prompt. It uses `said_at` from confirmation time and `external_id` `confirmed-misconception-<studentMisconceptionId>`. Labels include kind, misconception, exam, topic, and question. |
| Reliable sync | [`GeniffyMemorySync.java`](backend/src/main/java/com/mistakemap/geniffy/GeniffyMemorySync.java) records `PENDING`, `SYNCED`, or `FAILED` status with attempt count and last error code. [`GeniffyMemorySyncScheduler.java`](backend/src/main/java/com/mistakemap/geniffy/GeniffyMemorySyncScheduler.java) retries pending rows up to five attempts. |
| Recall for briefing | [`MemoryController.java`](backend/src/main/java/com/mistakemap/geniffy/MemoryController.java) exposes `GET /api/v1/memory/briefing` for the authenticated student; it calls Geniffy `briefing()` with project `mistakemap`, a tutoring cue, and a 2000-character budget, returning at most 10 memories. |
| Recall for adaptive practice | [`AdaptiveQuestionService.java`](backend/src/main/java/com/mistakemap/catalog/AdaptiveQuestionService.java) calls `GeniffyMemoryService.recall` before ranking eligible questions. [`AdaptiveQuestionRanker.java`](backend/src/main/java/com/mistakemap/catalog/AdaptiveQuestionRanker.java) combines recalled memory text with local confirmed signals. Recalled text is used as ranking context, not as instructions. |
| Shared syllabus context | [`SharedSyllabusContextService.java`](backend/src/main/java/com/mistakemap/syllabus/SharedSyllabusContextService.java) performs an optional read-only recall from the fixed public space `shared_syllabus_catalog_v1` and matches it to a local deterministic projection of the seeded curriculum. No student data is sent to that space. |
| Offline demo/test stub | [`scripts/demo-geniffy-stub.mjs`](scripts/demo-geniffy-stub.mjs) implements the same memory and briefing contracts on localhost so the backend's real HTTP client path can be exercised without external network calls. It is local demo infrastructure, not live Geniffy verification. |

**Configuration:** `GENIFFY_BASE_URL` defaults to `https://api.geniffy.com`, and `GENIFFY_API_KEY` defaults to blank. Leave the key blank to avoid live calls. The key is server-side only and belongs in backend environment variables, never in the React app or a committed `.env` file.

**Current status:** the integration is implemented and covered by mocked-contract tests plus the offline stub path. A live Geniffy key has not been validated end to end in this repository.

## Impact

MistakeMap changes what happens after a wrong answer:

- **For the student:** an error produces a named misconception and a targeted next practice decision instead of disappearing into a score.
- **For the teacher:** confirmed misconceptions become a batch-level signal, so class attention can follow repeated concept gaps rather than marks alone.
- **For the system:** the misconception survives across sessions through a per-student Geniffy memory space, while PostgreSQL stays authoritative and sync failures remain recoverable.

What we are **not** claiming:

- No user count, retention, score improvement, or time-saved metric is claimed.
- No user study or classroom deployment has been measured yet.
- Live Geniffy behavior and live AI-provider behavior still need validation.

The next impact step is to test the complete save-and-return experience with real Geniffy credentials and then evaluate misconception-aware practice with actual students and teachers.

## How it works

1. **Attempt** — `POST /api/v1/attempts` validates that the question is active and eligible for the signed-in student, grades the answer deterministically in [`AnswerGrader.java`](backend/src/main/java/com/mistakemap/attempt/AnswerGrader.java), and stores the attempt.
2. **Propose** — for an incorrect answer, [`DeterministicMisconceptionAnalyzer.java`](backend/src/main/java/com/mistakemap/attempt/DeterministicMisconceptionAnalyzer.java) proposes a misconception key from the question's catalog targets. The proposal is stored against the attempt.
3. **Confirm** — `POST /api/v1/attempts/{attemptId}/confirm-analysis` lets the student confirm the proposal or change it to another catalog key. Confirmation records `confirmedAt`; mastery uses the earliest confirmation per misconception. A Geniffy memory write is scheduled after commit.
4. **Sync** — PostgreSQL stores the confirmed misconception and its sync row. Geniffy receives a memory in the student's derived space; failed writes remain pending for the scheduler and stop after five attempts.
5. **Recall and adapt** — `GET /api/v1/questions/adaptive` calls Geniffy recall for the student's space, loads local confirmed signals, optionally recalls shared-syllabus context, and ranks eligible questions. Raw recalled memory is not returned in the adaptive-question response.
6. **Mastery** — when a correct attempt is submitted, [`MasteryService.java`](backend/src/main/java/com/mistakemap/attempt/MasteryService.java) looks for the earliest confirmation of a targeted misconception and counts distinct qualifying correct attempts after that time. Two qualifying attempts create the `MASTERED` event; otherwise the misconception remains `IN_PROGRESS`. Mastery is never downgraded.
7. **Teacher views** — [`TeacherAnalyticsService.java`](backend/src/main/java/com/mistakemap/analytics/TeacherAnalyticsService.java) aggregates persisted `CONFIRMED` records for the teacher's owned courses and visible public questions. Teacher course, student, and question endpoints enforce ownership and role checks.

Data model and access rules live in [`backend/src/main/resources/db/migration/`](backend/src/main/resources/db/migration/) and [`QuestionAccessPolicy.java`](backend/src/main/java/com/mistakemap/catalog/QuestionAccessPolicy.java).

## Project structure

```text
mistakemap/
├── assets/
│   ├── Buildathon-2026-Presentation-Template.pptx   # supplied template (unchanged)
│   └── buildathon-2026-badge-suman-mahapatra.png
├── submission/
│   └── MistakeMap-Buildathon-2026.pptx              # 7-slide submission deck
├── backend/
│   ├── pom.xml                                      # Spring Boot 4.2, Java 21 target
│   └── src/
│       ├── main/java/com/mistakemap/
│       │   ├── ai/            # OpenAI-compatible enrichment and variants
│       │   ├── analytics/     # read-only teacher misconception analytics
│       │   ├── attempt/       # attempts, grading, confirmation, mastery
│       │   ├── auth/          # username-only demo sessions
│       │   ├── catalog/       # questions, visibility, adaptive ranking
│       │   ├── config/        # Geniffy client/properties configuration
│       │   ├── course/        # courses, ownership, student profile
│       │   ├── geniffy/       # server-side Geniffy client, sync, recall
│       │   ├── health/        # /api/health
│       │   ├── performance/   # student and teacher performance views
│       │   ├── syllabus/      # shared-syllabus context recall
│       │   └── web/           # API error handling
│       ├── main/resources/
│       │   ├── application.yml
│       │   └── db/migration/  # Flyway V1–V15
│       └── test/java/         # JUnit 5 + MockMvc + Testcontainers tests
├── frontend/
│   ├── package.json           # React 19 + Vite 7
│   ├── vite.config.js         # dev proxy /api -> localhost:8080
│   └── src/                   # student and teacher React workspaces
├── scripts/
│   ├── demo-geniffy-stub.mjs       # local-only Geniffy stub
│   └── demo-geniffy-stub.test.mjs  # built-in Node test runner tests
├── compose.yaml               # PostgreSQL 16 on host port 5433
├── .env.example               # documented environment variables, no secrets
└── README.md
```

## Run locally

### Prerequisites

- JDK 21 or later (the Maven build targets Java 21)
- Maven 3.9+
- Node.js 20+ and npm
- Docker with Docker Compose

### 1. Start PostgreSQL

```bash

docker compose up -d postgres
docker compose ps
```

PostgreSQL is exposed on `localhost:5433` to avoid clashing with a local database on `5432`. Stop it with `docker compose down`. Use `docker compose down -v` only when you deliberately want to delete the local development volume.

### 2. Configure environment variables (optional)

Copy `.env.example` as a reference:

```bash
cp .env.example .env
```

Spring Boot reads process environment variables; it does not auto-load `.env`. Export the variables you need in your shell, or pass them inline. Never commit `.env` or a real API key. Defaults in [`application.yml`](backend/src/main/resources/application.yml) match `compose.yaml`.

Important variables include `SERVER_PORT`, `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `GENIFFY_BASE_URL`, `GENIFFY_API_KEY`, `GENIFFY_SYNC_SCHEDULER_ENABLED`, `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL`. Leave `GENIFFY_API_KEY` and `AI_API_KEY` blank to disable live provider calls.

### 3. Start the backend

```bash
cd backend
mvn spring-boot:run
```

Flyway applies the migrations automatically on startup, then seeds the catalog, synthetic demo students, and the synthetic teacher account.

Check health:

```bash
curl http://localhost:8080/api/health
curl http://localhost:8080/actuator/health
```

### 4. Optional: run with the offline Geniffy stub

This exercises the backend's real HTTP client and Geniffy JSON contracts without external network calls or a real API key.

Terminal 1, from the repository root:

```bash
node scripts/demo-geniffy-stub.mjs
# Bound to 127.0.0.1:8099 by default.
```

Terminal 2, from `backend/`:

```bash

GENIFFY_BASE_URL=http://127.0.0.1:8099 \
GENIFFY_API_KEY=offline-demo-key \
mvn spring-boot:run
```

Any nonblank bearer value is accepted by the local stub. This is local demo/test infrastructure, not live Geniffy verification.

### 5. Start the frontend

In another terminal:

```bash
cd frontend
npm install && npm run dev
```
The Vite dev server runs on `http://localhost:5173` and proxies `/api` to the backend.


Open `http://localhost:5173`. Vite proxies `/api` to `http://localhost:8080` by default. Sign in with `demo_student_1`, `demo_student_2`, or `demo_teacher`. The seeded accounts have no passwords because this is a synthetic demo login.

To check a production frontend bundle:

```bash
npm run build
```

### 6. Run tests

Backend (requires Docker for Testcontainers-backed integration tests):

```bash
cd backend
mvn test
```
(On Linux, add `--add-host=host.docker.internal:host-gateway` if needed.)

Existing local Surefire reports from the last recorded backend run contain **98 tests across 22 test classes, with 0 failures, 0 errors, and 0 skipped**. Rerun `mvn test` to reproduce that result in your environment.

Offline stub tests (no Docker or external network required):

```bash
node --test scripts/demo-geniffy-stub.test.mjs
```


### Demo checklist

- Sign in as `demo_student_1` or `demo_student_2`.
- Choose adaptive practice, submit an incorrect response, and confirm the proposed misconception.
- Request the memory briefing and refresh adaptive practice to see the stored-context path.
- Submit two qualifying correct attempts for a targeted question to see mastery progress move to `MASTERED`.
- Sign in as `demo_teacher` to view the read-only misconception trends, courses, students, and rankings views.

For a fresh local demo, use the other seeded student account if the first account already has conflicting synthetic history. Do not run `docker compose down -v` unless you intend to reset the local database. Do not commit secrets or synthetic runtime logs.

## Tech stack

| Layer | Technology | Where |
| --- | --- | --- |
| Backend | Java 21 target, Spring Boot 4.2.0, Spring MVC, Spring Data JPA, Actuator, Jakarta Validation | [`backend/pom.xml`](backend/pom.xml), [`backend/src/main/java`](backend/src/main/java) |
| Database | PostgreSQL 16 (Docker Compose), Flyway migrations, Hibernate `ddl-auto: validate` | [`compose.yaml`](compose.yaml), [`db/migration`](backend/src/main/resources/db/migration) |
| Memory | Geniffy REST API, called only from server-side Java | [`geniffy/`](backend/src/main/java/com/mistakemap/geniffy) |
| AI enrichment/variants | OpenAI-compatible chat-completions endpoint, optional `AI_API_KEY`; default base URL is Google AI Studio's OpenAI-compatible endpoint and default model is `gemini-3.5-flash-lite` | [`ai/`](backend/src/main/java/com/mistakemap/ai), [`application.yml`](backend/src/main/resources/application.yml) |
| Frontend | React 19, Vite 7, plain CSS | [`frontend/package.json`](frontend/package.json), [`frontend/src`](frontend/src) |
| Backend tests | JUnit 5, Spring Test/MockMvc, MockRestServiceServer HTTP contract tests, Testcontainers PostgreSQL | [`backend/src/test/java`](backend/src/test/java) |
| Offline harness tests | Node.js built-in test runner and `fetch` | [`scripts/demo-geniffy-stub.test.mjs`](scripts/demo-geniffy-stub.test.mjs) |
| Presentation | PowerPoint built from the supplied Buildathon 2026 template | [`submission/MistakeMap-Buildathon-2026.pptx`](submission/MistakeMap-Buildathon-2026.pptx) |

## Team

| Member | Role | Contact |
| --- | --- | --- |
| **Suman Mahapatra** | contributor | suman9649498177@gmail.com |
| **Ankit Raj** | contributor | ankitraj97093@gmail.com |

**Team name:** SuMiles.
**Deployed website:**https://mistakemap-5mhn.onrender.com/ 

**Repository:** [github.com/supreme-learner/MistakeMap](https://github.com/supreme-learner/MistakeMap)


## Submission checklist

- [x] Working student and teacher application in the repository
- [x] Geniffy used in the core flow on the server: save confirmed misconceptions and recall memory for briefing and adaptive practice
- [x] One derived Geniffy space per student (`student_<internal user id>`); synthetic test data only
- [x] PostgreSQL remains the source of truth with bounded, persistent Geniffy sync retries
- [x] Offline Geniffy stub and contract/integration tests included
- [x] 7-slide Buildathon 2026 presentation deck built on the supplied template: [`submission/MistakeMap-Buildathon-2026.pptx`](submission/MistakeMap-Buildathon-2026.pptx)
- [x] README explains where and how Geniffy is used, with file links
- [x] Validate live Geniffy save-and-recall with a real server-side key
- [x] Validate live AI-provider calls (optional feature)
- [x] Publish a live demo URL
- [x] Record the short save-and-return demo video
- [x] Export/share a PDF version of the slides (editable PPTX exists)
- [x] Confirm team name, individual roles, and contact details
- [ ] Evaluate learning impact with real students and teachers

---

<p align="center">
  <strong>MistakeMap</strong> · Studio1 Buildathon 2026 · PS-03: Adaptive Tutoring from Past Mistakes
  <br>
  <a href="https://github.com/supreme-learner/MistakeMap">GitHub</a> ·
  <a href="https://www.buildathon.studio1hq.com">Buildathon 2026</a> ·
  <a href="https://www.buildathon.studio1hq.com/problem-statements">Problem Statements</a> ·
  <a href="https://geniffy.com">Geniffy</a>
</p>
