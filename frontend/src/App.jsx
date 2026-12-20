import { useCallback, useEffect, useRef, useState } from 'react'
import StudentCourseDetail from './StudentCourseDetail'
import StudentPerformance from './StudentPerformance'
import StudentProfile from './StudentProfile'
import TeacherCourseDetail from './TeacherCourseDetail'
import TeacherCourses from './TeacherCourses'
import TeacherOverview from './TeacherOverview'
import TeacherRankings from './TeacherRankings'
import TeacherStudents from './TeacherStudents'
import {
  confirmAnalysis,
  demoLogin,
  demoLogout,
  getAttempt,
  getHealth,
  getMe,
  getMyProfile,
  getMemoryBriefing,
  getPracticeWeaknesses,
  generatePracticeQuestions,
  markPracticeSolved,
  getTeacherMisconceptionAnalytics,
  listAdaptiveQuestions,
  submitAttempt,
} from './api/client'

const DEMO_ACCOUNTS = [
  { username: 'demo_student_1', label: 'demo_student_1 · Student' },
  { username: 'demo_student_2', label: 'demo_student_2 · Student' },
  { username: 'demo_teacher', label: 'demo_teacher · Teacher analytics' },
]
const CONFIDENCE_OPTIONS = [1, 2, 3, 4, 5]
const DEFAULT_LIMIT = 5
const MAX_RECENT_ATTEMPTS = 8
const REQUIRED_QUALIFYING_ATTEMPTS = 2

function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `attempt-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function emptyDraft() {
  return {
    answer: '',
    reasoning: '',
    confidence: 3,
    idempotencyKey: createIdempotencyKey(),
  }
}

function messageFor(error, fallback) {
  return error && typeof error.message === 'string' && error.message.trim()
    ? error.message
    : fallback
}

function fieldErrorsFor(error) {
  return error && error.fieldErrors && typeof error.fieldErrors === 'object'
    ? error.fieldErrors
    : {}
}

function formatDateTime(value) {
  if (!value) {
    return 'Not available'
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return String(value)
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function emptyMasteryState() {
  return {
    attemptId: null,
    questionId: null,
    analysis: null,
    refreshStatus: 'idle',
    refreshError: '',
  }
}

function FieldErrors({ fieldErrors }) {
  const entries = fieldErrors ? Object.entries(fieldErrors) : []
  if (entries.length === 0) {
    return null
  }
  return (
    <ul className="field-errors">
      {entries.map(([field, message]) => (
        <li key={field}>
          <strong>{field}:</strong> {message}
        </li>
      ))}
    </ul>
  )
}

function BackendStatus({ health }) {
  const label =
    health.state === 'ok'
      ? 'Backend online'
      : health.state === 'error'
        ? 'Backend unreachable'
        : 'Checking backend'

  return (
    <div
      className={`status-pill status-${health.state}`}
      role="status"
      aria-live="polite"
      title={
        health.state === 'error'
          ? health.message
          : 'Backend health check at /api/health'
      }
    >
      <span className="status-dot" aria-hidden="true" />
      {label}
    </div>
  )
}

function LoginView({
  username,
  onUsernameChange,
  onSubmit,
  submitting,
  error,
  notice,
}) {
  return (
    <section className="login-grid" aria-labelledby="login-title">
      <div className="login-intro">
        <p className="eyebrow">MistakeMap demo</p>
        <h1 id="login-title">Practise the next question your misconceptions point to.</h1>
        <p className="lede">
          Sign in with a seeded demo account to try the full student loop:
          adaptive practice, deterministic grading, misconception confirmation,
          and an on-demand memory briefing. Demo teachers can open the read-only
          misconception analytics dashboard.
        </p>

        <ol className="workflow-list">
          <li>
            <span className="workflow-number">1</span>
            <div>
              <strong>Practise</strong>
              <p>
                Load an eligible question and submit an answer with your reasoning
                and confidence.
              </p>
            </div>
          </li>
          <li>
            <span className="workflow-number">2</span>
            <div>
              <strong>Reflect</strong>
              <p>
                A wrong answer proposes a misconception from the catalog. Confirm it
                when it fits your reasoning.
              </p>
            </div>
          </li>
          <li>
            <span className="workflow-number">3</span>
            <div>
              <strong>Recall</strong>
              <p>
                Request a memory briefing to see what the backend recalls for your
                student session.
              </p>
            </div>
          </li>
        </ol>

        <p className="form-hint">
          Demo accounts and synthetic data only. Geniffy recall depends on backend
          configuration; the browser never receives API keys or Geniffy space
          identifiers. Choose demo_teacher to view read-only teacher analytics.
        </p>
      </div>

      <div className="card login-card">
        <p className="eyebrow">Demo session</p>
        <h2>Sign in</h2>
        <p className="card-note">
          Choose a seeded demo student or the demo teacher. The backend creates a
          session cookie for subsequent requests.
        </p>

        {notice && (
          <div className="banner banner-info" role="status">
            {notice}
          </div>
        )}

        {error && (
          <div className="form-error" role="alert">
            <p>{messageFor(error, 'Could not sign in.')}</p>
            <FieldErrors fieldErrors={fieldErrorsFor(error)} />
          </div>
        )}

        <form className="login-form" onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="demo-username">Demo account</label>
            <select
              id="demo-username"
              value={username}
              onChange={(event) => onUsernameChange(event.target.value)}
              disabled={submitting}
            >
              {DEMO_ACCOUNTS.map((account) => (
                <option key={account.username} value={account.username}>
                  {account.label}
                </option>
              ))}
            </select>
          </div>
          <button className="button button-primary" type="submit" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in to demo'}
          </button>
        </form>
      </div>
    </section>
  )
}

function MemoryContent({ data }) {
  const briefing = data && typeof data.briefing === 'string' ? data.briefing.trim() : ''
  const memories = data && Array.isArray(data.memories) ? data.memories : []

  if (!briefing && memories.length === 0) {
    return (
      <div className="state-block state-empty state-compact">
        <p>
          Recall returned no briefing text or memories yet. Confirmed misconceptions
          may appear here after the backend stores and recalls them.
        </p>
      </div>
    )
  }

  return (
    <div className="memory-content">
      {briefing && (
        <div className="briefing-box">
          <h3>Briefing</h3>
          <p>{briefing}</p>
        </div>
      )}
      {memories.length > 0 ? (
        <ul className="memory-list">
          {memories.map((memory, index) => (
            <li className="memory-item" key={`${memory.kind || 'memory'}-${index}`}>
              <p>{memory.text || 'No memory text returned.'}</p>
              <div className="meta-tags">
                {memory.kind && <span className="meta-tag">Kind: {memory.kind}</span>}
                {memory.status && <span className="meta-tag">Status: {memory.status}</span>}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="form-hint">No structured memory items were returned.</p>
      )}
    </div>
  )
}

function MasteryProgress({ state, onRetry }) {
  const analysis = state?.analysis
  const questionId = state?.questionId
  const confirmed = Boolean(analysis && analysis.status === 'CONFIRMED')
  const masteryStatus = confirmed ? analysis.masteryStatus : null
  const hasStatus =
    masteryStatus === 'IN_PROGRESS' || masteryStatus === 'MASTERED'
  const hasCount =
    confirmed &&
    Number.isInteger(analysis.qualifyingAttemptCount) &&
    analysis.qualifyingAttemptCount >= 0
  const count = hasCount ? analysis.qualifyingAttemptCount : null
  const mastered = masteryStatus === 'MASTERED'
  const completed = hasCount
    ? Math.min(count, REQUIRED_QUALIFYING_ATTEMPTS)
    : 0
  const percent = hasCount
    ? Math.min(100, (count / REQUIRED_QUALIFYING_ATTEMPTS) * 100)
    : 0
  const label = analysis?.confirmed?.label || 'Confirmed misconception'
  const refreshing = state?.refreshStatus === 'loading'
  const refreshError =
    state?.refreshStatus === 'error' ? state.refreshError : ''
  const hasProgress = hasStatus || hasCount

  return (
    <section
      className="card mastery-card"
      aria-labelledby="mastery-title"
      aria-busy={refreshing || undefined}
    >
      <div className="card-heading">
        <div>
          <p className="eyebrow">Mastery progress</p>
          <h2 id="mastery-title">Confirmed misconception</h2>
        </div>
        {confirmed && hasStatus && (
          <span
            className={`status-badge ${
              mastered ? 'badge-confirmed' : 'badge-progress'
            }`}
          >
            {mastered ? 'Mastered' : 'In progress'}
          </span>
        )}
      </div>
      <p className="card-note">
        Backend-reported progress for the confirmed misconception you most
        recently confirmed or selected. Memory text is never used to infer
        mastery.
      </p>

      {!confirmed ? (
        <div className="state-block state-empty state-compact">
          <p>
            Confirm a proposed misconception after an incorrect answer to start
            tracking mastery progress.
          </p>
        </div>
      ) : (
        <div className="mastery-content">
          <p className="mastery-label">{label}</p>
          <div className="meta-tags">
            {questionId != null && (
              <span className="meta-tag">Question #{questionId}</span>
            )}
            {analysis.confirmedAt && (
              <span className="meta-tag">
                Confirmed {formatDateTime(analysis.confirmedAt)}
              </span>
            )}
          </div>

          {hasProgress ? (
            <>
              {hasCount && (
                <div className="mastery-meter">
                  <div
                    className="mastery-progress-track"
                    role="progressbar"
                    aria-label="Qualifying correct attempts"
                    aria-valuemin={0}
                    aria-valuemax={REQUIRED_QUALIFYING_ATTEMPTS}
                    aria-valuenow={completed}
                    aria-valuetext={
                      mastered
                        ? `${count} qualifying correct attempt${
                            count === 1 ? '' : 's'
                          } recorded; mastery reached`
                        : `${count} of ${REQUIRED_QUALIFYING_ATTEMPTS} qualifying correct attempts`
                    }
                  >
                    <span
                      className={`mastery-progress-fill ${
                        mastered ? 'mastery-progress-mastered' : ''
                      }`}
                      style={{ width: `${percent}%` }}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="mastery-progress-meta">
                    <span>
                      {mastered
                        ? `${count} qualifying correct attempt${
                            count === 1 ? '' : 's'
                          } recorded`
                        : `${count}/${REQUIRED_QUALIFYING_ATTEMPTS} qualifying correct attempts`}
                    </span>
                    <span>
                      {mastered
                        ? 'Mastered'
                        : `Goal: ${REQUIRED_QUALIFYING_ATTEMPTS}`}
                    </span>
                  </div>
                </div>
              )}

              {mastered ? (
                <p className="mastery-status-line" role="status" aria-live="polite">
                  <strong>Mastered.</strong>{' '}
                  {hasCount
                    ? `${count} qualifying correct attempt${
                        count === 1 ? '' : 's'
                      } recorded.`
                    : 'The backend reported mastery for this misconception.'}
                  {analysis.masteredAt
                    ? ` Mastered on ${formatDateTime(analysis.masteredAt)}.`
                    : ''}
                </p>
              ) : hasStatus ? (
                <p className="mastery-status-line" role="status" aria-live="polite">
                  <strong>
                    {hasCount
                      ? `${count}/${REQUIRED_QUALIFYING_ATTEMPTS} qualifying correct attempts.`
                      : 'In progress.'}
                  </strong>{' '}
                  {hasCount && count < REQUIRED_QUALIFYING_ATTEMPTS
                    ? 'Two distinct correct attempts after confirmation are needed.'
                    : 'Keep practising; the backend has not reported mastery yet.'}
                </p>
              ) : (
                <p className="mastery-status-line" role="status" aria-live="polite">
                  <strong>
                    {hasCount
                      ? `${count} qualifying correct attempt${
                          count === 1 ? '' : 's'
                        } recorded.`
                      : 'Progress details are limited.'}
                  </strong>{' '}
                  The backend did not return a mastery status for this analysis.
                </p>
              )}
            </>
          ) : (
            <div className="mastery-missing">
              <p className="form-hint">
                This confirmed analysis did not include mastery progress fields.
                Refresh the attempt to try again.
              </p>
              {state.attemptId != null && (
                <button
                  type="button"
                  className="button button-small button-secondary"
                  onClick={onRetry}
                  disabled={refreshing}
                >
                  {refreshing ? 'Refreshing…' : 'Refresh progress'}
                </button>
              )}
            </div>
          )}

          {hasProgress &&
            (!hasStatus || !hasCount) &&
            state.attemptId != null && (
              <div className="mastery-missing">
                <button
                  type="button"
                  className="button button-small button-secondary"
                  onClick={onRetry}
                  disabled={refreshing}
                >
                  {refreshing ? 'Refreshing…' : 'Refresh progress'}
                </button>
              </div>
            )}

          {refreshing && (
            <p className="mastery-refreshing" role="status">
              Refreshing mastery progress…
            </p>
          )}

          {refreshError && (
            <div className="inline-notice inline-notice-warning" role="alert">
              <span>
                {refreshError} Showing the last confirmed backend response.
              </span>
              <button
                type="button"
                className="button button-small button-ghost"
                onClick={onRetry}
                disabled={refreshing || state.attemptId == null}
              >
                Retry refresh
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function RecentDetail({ detail }) {
  if (detail.status === 'loading') {
    return (
      <div className="recent-detail">
        <div className="state-block state-loading state-compact" role="status">
          <span className="spinner" aria-hidden="true" />
          Loading attempt details…
        </div>
      </div>
    )
  }

  if (detail.status === 'error') {
    return (
      <div className="recent-detail">
        <div className="form-error" role="alert">
          <p>{detail.error}</p>
        </div>
      </div>
    )
  }

  const attempt = detail.data
  if (!attempt) {
    return null
  }

  return (
    <div className="recent-detail" aria-live="polite">
      <div className="recent-detail-heading">
        <h3>Attempt details · Question #{attempt.questionId}</h3>
        <span
          className={`status-badge ${
            attempt.correct ? 'badge-correct' : 'badge-wrong'
          }`}
        >
          {attempt.correct ? 'Correct' : 'Incorrect'}
        </span>
      </div>
      <dl className="detail-list">
        <div>
          <dt>Submitted answer</dt>
          <dd>{attempt.submittedAnswer}</dd>
        </div>
        <div>
          <dt>Reasoning</dt>
          <dd>{attempt.reasoning}</dd>
        </div>
        <div>
          <dt>Confidence</dt>
          <dd>{attempt.confidence} / 5</dd>
        </div>
        <div>
          <dt>Time taken</dt>
          <dd>{attempt.timeTakenSeconds}s</dd>
        </div>
        <div>
          <dt>Submitted</dt>
          <dd>{formatDateTime(attempt.submittedAt)}</dd>
        </div>
        <div>
          <dt>Analysis</dt>
          <dd>{attempt.analysis ? attempt.analysis.status : 'No proposal'}</dd>
        </div>
      </dl>
      {attempt.analysis && (
        <p className="form-hint">
          Proposed: {attempt.analysis.proposed?.label || '—'}
          {attempt.analysis.confirmed
            ? ` · Confirmed: ${attempt.analysis.confirmed.label}`
            : ''}
          {attempt.analysis.corrected ? ' · Corrected from proposal' : ''}
        </p>
      )}
      <p className="form-hint">Reloaded from the backend attempt endpoint.</p>
    </div>
  )
}

function AttemptResult({
  attempt,
  confirmState,
  onConfirm,
  onNext,
  eligibleCount,
  adaptiveStatus,
}) {
  const analysis = attempt.analysis
  const isProposed = analysis && analysis.status === 'PROPOSED'
  const isConfirmed = analysis && analysis.status === 'CONFIRMED'

  return (
    <div className="result-panel">
      <div
        className={`result-banner ${
          attempt.correct ? 'result-correct' : 'result-wrong'
        }`}
        role="status"
      >
        <span className="result-badge">
          {attempt.correct ? 'Correct' : 'Incorrect'}
        </span>
        <p>
          {attempt.correct
            ? 'Nice work. This question will be excluded from your next adaptive list.'
            : 'Not quite — that is useful information. Review the proposed misconception below, then confirm it if it fits your reasoning.'}
        </p>
      </div>

      <dl className="result-meta">
        <div>
          <dt>Submitted answer</dt>
          <dd>{attempt.submittedAnswer}</dd>
        </div>
        <div>
          <dt>Reasoning</dt>
          <dd>{attempt.reasoning}</dd>
        </div>
        <div>
          <dt>Confidence</dt>
          <dd>{attempt.confidence} / 5</dd>
        </div>
        <div>
          <dt>Time taken</dt>
          <dd>{attempt.timeTakenSeconds}s</dd>
        </div>
        <div>
          <dt>Submitted</dt>
          <dd>{formatDateTime(attempt.submittedAt)}</dd>
        </div>
      </dl>

      {!attempt.correct && analysis && (
        <div className="analysis-box">
          <div className="analysis-heading">
            <span
              className={`status-badge ${
                isConfirmed ? 'badge-confirmed' : 'badge-proposed'
              }`}
            >
              {isConfirmed ? 'Misconception confirmed' : 'Proposed misconception'}
            </span>
            {isConfirmed && (
              <span className="analysis-note">
                {analysis.corrected ? 'Corrected from proposal' : 'Confirmed as proposed'}
              </span>
            )}
          </div>

          <p className="analysis-label">
            {analysis.proposed?.label || 'Unspecified proposal'}
          </p>
          <p className="analysis-description">
            {analysis.proposed?.description || 'No description was returned.'}
          </p>

          {isProposed && (
            <div className="analysis-action">
              <button
                className="button button-primary"
                type="button"
                onClick={onConfirm}
                disabled={confirmState.status === 'submitting'}
              >
                {confirmState.status === 'submitting'
                  ? 'Confirming…'
                  : 'Confirm this misconception'}
              </button>
              {confirmState.status === 'error' && (
                <div className="form-error" role="alert">
                  <p>{confirmState.message}</p>
                  <FieldErrors fieldErrors={confirmState.fieldErrors} />
                </div>
              )}
            </div>
          )}

          {isConfirmed && (
            <div className="confirmed-summary">
              <p>
                <strong>Confirmed:</strong>{' '}
                {analysis.confirmed?.label || 'Misconception recorded'}
              </p>
              {analysis.confirmed?.description && (
                <p className="analysis-description">{analysis.confirmed.description}</p>
              )}
              <p className="form-hint">
                Confirmed at {formatDateTime(analysis.confirmedAt)}. Use Student
                memory to request a fresh recall.
              </p>
            </div>
          )}
        </div>
      )}

      {!attempt.correct && !analysis && (
        <p className="form-hint">No misconception analysis was returned for this attempt.</p>
      )}

      <div className="result-actions">
        <button
          className="button button-primary"
          type="button"
          onClick={onNext}
          disabled={
            adaptiveStatus === 'loading' ||
            confirmState.status === 'submitting'
          }
        >
          Start next adaptive question
        </button>
        <span className="form-hint">
          {eligibleCount > 0
            ? `${eligibleCount} eligible question${eligibleCount === 1 ? '' : 's'} loaded.`
            : 'No eligible questions currently loaded; refresh will check again.'}
        </span>
      </div>
    </div>
  )
}

function parseDurationDays(value) {
  if (!value) {
    return null
  }
  const text = String(value).trim()
  const match = text.match(
    /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|days?|d|weeks?|w|months?|mo|years?|y)\b/i,
  )
  if (!match) {
    const numeric = Number(text)
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null
  }
  const amount = Number(match[1])
  if (!Number.isFinite(amount) || amount <= 0) {
    return null
  }
  const unit = match[2].toLowerCase()
  if (unit.startsWith('h')) {
    return amount / 24
  }
  if (unit.startsWith('d')) {
    return amount
  }
  if (unit.startsWith('w')) {
    return amount * 7
  }
  if (unit === 'mo' || unit.startsWith('month')) {
    return amount * 30
  }
  if (unit.startsWith('m')) {
    return amount * 30
  }
  if (unit.startsWith('y')) {
    return amount * 365
  }
  return null
}

function formatDurationMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) {
    return '0 days'
  }
  const hours = ms / 3600000
  if (hours < 24) {
    return `${hours.toFixed(1)} hours`
  }
  const days = ms / 86400000
  if (days >= 14) {
    return `${(days / 7).toFixed(1)} weeks`
  }
  return `${days.toFixed(1)} days`
}

function formatCourseDateTime(value) {
  if (!value) {
    return ''
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return String(value)
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function CourseProgress({ course, onChooseCourse, onOpenCourse }) {
  const durationDays = course ? parseDurationDays(course.duration) : null
  const startDate = course?.startTiming ? new Date(course.startTiming) : null
  const hasValidStart = startDate && !Number.isNaN(startDate.getTime())
  const hasSchedule = Boolean(course && hasValidStart && durationDays)

  let completedPercent = 0
  let remainingPercent = 100
  let completedMs = 0
  let remainingMs = 0
  let totalMs = 0
  let state = 'in-progress'

  if (hasSchedule) {
    totalMs = durationDays * 86400000
    const now = Date.now()
    const startMs = startDate.getTime()
    const endMs = startMs + totalMs
    completedMs = Math.min(Math.max(now - startMs, 0), totalMs)
    remainingMs = Math.max(endMs - now, 0)
    completedPercent = (completedMs / totalMs) * 100
    remainingPercent = (remainingMs / totalMs) * 100
    if (now < startMs) {
      state = 'upcoming'
    } else if (now >= endMs) {
      state = 'completed'
    }
  }

  return (
    <section className="card course-progress-card" aria-labelledby="course-progress-title">
      <div className="card-heading">
        <div>
          <p className="eyebrow">Course progress</p>
          <h2 id="course-progress-title">
            {course ? (
              <button
                type="button"
                className="course-link"
                onClick={onOpenCourse}
              >
                {course.name}
              </button>
            ) : (
              'No course selected'
            )}
          </h2>
        </div>
        {course && (
          <div className="course-heading-actions">
            <span className="count-chip">{course.exam}</span>
            <button
              type="button"
              className="button button-small button-secondary"
              onClick={onOpenCourse}
            >
              Open course
            </button>
          </div>
        )}
      </div>

      {!course && (
        <div className="state-block state-empty state-compact">
          <strong>Choose a course to see your progress.</strong>
          <p>
            Open your profile to subscribe to a teacher-created course and see
            its questions and your performance.
          </p>
          <button type="button" className="button button-primary" onClick={onChooseCourse}>
            Choose a course
          </button>
        </div>
      )}

      {course && !hasSchedule && (
        <div className="state-block state-warning state-compact">
          <strong>Course schedule is not complete yet.</strong>
          <p>
            Your teacher needs to set a valid course start timing and a duration
            such as “12 weeks” or “90 days” to calculate completed and remaining
            time.
          </p>
        </div>
      )}

      {hasSchedule && (
        <>
          <div className="progress-metric-grid">
            <div className="perf-metric">
              <span className="perf-metric-label">Completed</span>
              <strong>{completedPercent.toFixed(1)}%</strong>
              <span className="form-hint">
                {formatDurationMs(completedMs)} of {formatDurationMs(totalMs)}
              </span>
            </div>
            <div className="perf-metric">
              <span className="perf-metric-label">Time remaining</span>
              <strong>{formatDurationMs(remainingMs)}</strong>
              <span className="form-hint">
                {state === 'upcoming'
                  ? `Starts ${formatCourseDateTime(course.startTiming)}`
                  : state === 'completed'
                    ? 'Course window ended'
                    : `${remainingPercent.toFixed(1)}% of course time left`}
              </span>
            </div>
          </div>

          <div className="course-progress-track" role="img" aria-label={`Course ${completedPercent.toFixed(1)}% complete`}>
            <span
              className="course-progress-fill"
              style={{ width: `${completedPercent}%` }}
            />
          </div>

          <p className="form-hint">
            Started {formatCourseDateTime(course.startTiming)} · Duration{' '}
            {course.duration}
            {state === 'upcoming'
              ? ' · Course has not started yet.'
              : state === 'completed'
                ? ' · Course duration finished.'
                : ''}
          </p>
        </>
      )}
    </section>
  )
}

function StudentWorkspace({ student, onUnauthorized }) {
  const [filters, setFilters] = useState({
    topic: '',
    limit: String(DEFAULT_LIMIT),
  })
  const [appliedFilters, setAppliedFilters] = useState({
    topic: '',
    limit: DEFAULT_LIMIT,
  })
  const [profileState, setProfileState] = useState({
    status: 'loading',
    data: null,
    error: null,
  })
  const [filterError, setFilterError] = useState('')
  const [adaptiveStatus, setAdaptiveStatus] = useState('idle')
  const [activeTab, setActiveTab] = useState('dashboard')
  const [openCourse, setOpenCourse] = useState(false)
  const [adaptiveError, setAdaptiveError] = useState(null)
  const [eligibleQuestions, setEligibleQuestions] = useState([])
  const [activeQuestion, setActiveQuestion] = useState(null)
  const [questionVersion, setQuestionVersion] = useState(0)
  const openedAtRef = useRef(Date.now())
  const activeRef = useRef(true)
  const frozenTimeTakenRef = useRef(null)
  const recentRequestRef = useRef(0)
  const masteryRequestRef = useRef(0)
  const masteryAttemptIdRef = useRef(null)
  const focusIntentRef = useRef(0)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [draft, setDraft] = useState(() => emptyDraft())
  const [submitState, setSubmitState] = useState({
    status: 'idle',
    message: '',
    fieldErrors: {},
  })
  const [currentAttempt, setCurrentAttempt] = useState(null)
  const [confirmState, setConfirmState] = useState({
    status: 'idle',
    message: '',
    fieldErrors: {},
  })
  const [memory, setMemory] = useState({
    status: 'idle',
    data: null,
    error: null,
  })
  const [recentAttempts, setRecentAttempts] = useState([])
  const [recentDetail, setRecentDetail] = useState({
    status: 'idle',
    attemptId: null,
    data: null,
    error: null,
  })
  const [masteryState, setMasteryState] = useState(() => emptyMasteryState())
  const [practiceStatus, setPracticeStatus] = useState('idle')
  const [practiceWeaknesses, setPracticeWeaknesses] = useState([])
  const [practiceQuestions, setPracticeQuestions] = useState([])
  const [practiceError, setPracticeError] = useState(null)
  const [activePracticeQuestion, setActivePracticeQuestion] = useState(null)
  const [practiceDraft, setPracticeDraft] = useState(() => ({
    answer: '',
    reasoning: '',
    confidence: 3,
  }))
  const [practiceSubmitState, setPracticeSubmitState] = useState({
    status: 'idle',
    message: '',
    fieldErrors: {},
  })

  useEffect(() => {
    activeRef.current = true
    return () => {
      activeRef.current = false
    }
  }, [])

  function clearMasteryFocus() {
    masteryRequestRef.current += 1
    masteryAttemptIdRef.current = null
    setMasteryState(emptyMasteryState())
  }

  function focusMasteryAttempt(attempt) {
    masteryRequestRef.current += 1
    if (!attempt?.analysis || attempt.analysis.status !== 'CONFIRMED') {
      masteryAttemptIdRef.current = null
      setMasteryState(emptyMasteryState())
      return
    }
    masteryAttemptIdRef.current = attempt.id
    setMasteryState({
      attemptId: attempt.id,
      questionId: attempt.questionId,
      analysis: attempt.analysis,
      refreshStatus: 'idle',
      refreshError: '',
    })
  }

  async function refreshMastery(attemptId) {
    if (!attemptId) {
      return
    }
    const requestId = masteryRequestRef.current + 1
    masteryRequestRef.current = requestId
    setMasteryState((previous) =>
      previous.attemptId === attemptId
        ? { ...previous, refreshStatus: 'loading', refreshError: '' }
        : previous,
    )
    try {
      const attempt = await getAttempt(attemptId)
      if (!activeRef.current || requestId !== masteryRequestRef.current) {
        return
      }
      if (!attempt?.analysis || attempt.analysis.status !== 'CONFIRMED') {
        setMasteryState((previous) =>
          previous.attemptId === attemptId
            ? {
                ...previous,
                refreshStatus: 'error',
                refreshError:
                  'The backend did not return confirmed mastery data for this attempt.',
              }
            : previous,
        )
        return
      }
      setMasteryState((previous) =>
        previous.attemptId === attemptId
          ? {
              attemptId: attempt.id,
              questionId: attempt.questionId,
              analysis: attempt.analysis,
              refreshStatus: 'idle',
              refreshError: '',
            }
          : previous,
      )
    } catch (error) {
      if (!activeRef.current || requestId !== masteryRequestRef.current) {
        return
      }
      if (error?.status === 401) {
        onUnauthorized()
        return
      }
      setMasteryState((previous) =>
        previous.attemptId === attemptId
          ? {
              ...previous,
              refreshStatus: 'error',
              refreshError: messageFor(
                error,
                'Could not refresh mastery progress.',
              ),
            }
          : previous,
      )
    }
  }

  function startQuestion(question) {
    openedAtRef.current = Date.now()
    frozenTimeTakenRef.current = null
    setElapsedSeconds(0)
    setQuestionVersion((version) => version + 1)
    setActiveQuestion(question)
    setCurrentAttempt(null)
    setSubmitState({ status: 'idle', message: '', fieldErrors: {} })
    setConfirmState({ status: 'idle', message: '', fieldErrors: {} })
    setDraft(emptyDraft())
  }

  function applyAdaptiveList(questions, resetQuestion) {
    setEligibleQuestions(questions)
    if (!resetQuestion) {
      return
    }
    if (questions.length > 0) {
      startQuestion(questions[0])
      return
    }
    setActiveQuestion(null)
    setCurrentAttempt(null)
    setSubmitState({ status: 'idle', message: '', fieldErrors: {} })
    setConfirmState({ status: 'idle', message: '', fieldErrors: {} })
    setDraft(emptyDraft())
    setElapsedSeconds(0)
    frozenTimeTakenRef.current = null
  }

  async function loadAdaptive({
    resetQuestion = true,
    filters: requestFilters = appliedFilters,
  } = {}) {
    setAdaptiveStatus('loading')
    setAdaptiveError(null)
    if (resetQuestion) {
      setActiveQuestion(null)
      setCurrentAttempt(null)
      setSubmitState({ status: 'idle', message: '', fieldErrors: {} })
      setConfirmState({ status: 'idle', message: '', fieldErrors: {} })
    }

    try {
      const data = await listAdaptiveQuestions(requestFilters)
      if (!activeRef.current) {
        return
      }
      const questions = Array.isArray(data) ? data : []
      setAdaptiveStatus('success')
      applyAdaptiveList(questions, resetQuestion)
    } catch (error) {
      if (!activeRef.current) {
        return
      }
      if (error?.status === 401) {
        onUnauthorized()
        return
      }
      setAdaptiveError(error)
      setAdaptiveStatus('error')
    }
  }

  const handleProfileChange = useCallback((profile) => {
    setProfileState({ status: 'success', data: profile, error: null })
  }, [])

  const loadProfile = useCallback(async () => {
    setProfileState((previous) => ({
      status: 'loading',
      data: previous.data,
      error: null,
    }))
    try {
      const profile = await getMyProfile()
      if (!activeRef.current) {
        return
      }
      setProfileState({ status: 'success', data: profile, error: null })
    } catch (error) {
      if (!activeRef.current) {
        return
      }
      if (error?.status === 401) {
        onUnauthorized()
        return
      }
      setProfileState({ status: 'error', data: null, error })
    }
  }, [onUnauthorized])

  useEffect(() => {
    loadProfile()
    // Load the student profile once when the workspace mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const currentCourseId = profileState.data?.currentCourse?.id ?? null
  const currentCourse = profileState.data?.currentCourse || null
  const hasCourse = currentCourseId != null

  useEffect(() => {
    // Practice questions were removed from the student dashboard; keep the
    // adaptive state idle so no practice requests are made.
    setEligibleQuestions([])
    setActiveQuestion(null)
    setCurrentAttempt(null)
    setAdaptiveStatus('idle')
  }, [currentCourseId])

  useEffect(() => {
    if (!activeQuestion || currentAttempt) {
      return undefined
    }
    const updateElapsed = () => {
      setElapsedSeconds(
        Math.max(0, Math.floor((Date.now() - openedAtRef.current) / 1000)),
      )
    }
    updateElapsed()
    const interval = window.setInterval(updateElapsed, 1000)
    return () => window.clearInterval(interval)
  }, [activeQuestion, questionVersion, currentAttempt])

  function handleFilterSubmit(event) {
    event.preventDefault()
    if (
      submitState.status === 'submitting' ||
      confirmState.status === 'submitting'
    ) {
      return
    }
    const limitValue = Number(filters.limit)
    if (!Number.isInteger(limitValue) || limitValue < 1 || limitValue > 50) {
      setFilterError('Limit must be a whole number from 1 to 50.')
      return
    }
    setFilterError('')
    const nextFilters = {
      topic: filters.topic.trim(),
      limit: limitValue,
    }
    setAppliedFilters(nextFilters)
    loadAdaptive({ resetQuestion: true, filters: nextFilters })
  }

  function handleNextQuestion() {
    if (
      adaptiveStatus === 'loading' ||
      submitState.status === 'submitting' ||
      confirmState.status === 'submitting'
    ) {
      return
    }
    if (eligibleQuestions.length === 0) {
      loadAdaptive({ resetQuestion: true, filters: appliedFilters })
      return
    }
    if (!activeQuestion) {
      startQuestion(eligibleQuestions[0])
      return
    }
    const currentIndex = eligibleQuestions.findIndex(
      (question) => question.id === activeQuestion.id,
    )
    const nextIndex =
      currentIndex === -1 ? 0 : (currentIndex + 1) % eligibleQuestions.length
    startQuestion(eligibleQuestions[nextIndex])
  }

  async function handleSubmitAttempt(event) {
    event.preventDefault()
    if (!activeQuestion || submitState.status === 'submitting') {
      return
    }

    const answer = draft.answer.trim()
    const reasoning = draft.reasoning.trim()
    if (!answer || !reasoning) {
      setSubmitState({
        status: 'error',
        message: 'Add an answer and a short reasoning note before submitting.',
        fieldErrors: {},
      })
      return
    }

    setSubmitState({ status: 'submitting', message: '', fieldErrors: {} })
    if (frozenTimeTakenRef.current == null) {
      frozenTimeTakenRef.current = Math.max(
        0,
        Math.floor((Date.now() - openedAtRef.current) / 1000),
      )
    }
    const timeTakenSeconds = frozenTimeTakenRef.current

    try {
      const attempt = await submitAttempt(
        {
          questionId: activeQuestion.id,
          answer,
          reasoning,
          confidence: Number(draft.confidence),
          timeTakenSeconds,
        },
        draft.idempotencyKey,
      )
      if (!activeRef.current) {
        return
      }
      setCurrentAttempt(attempt)
      setSubmitState({ status: 'success', message: '', fieldErrors: {} })
      setConfirmState({ status: 'idle', message: '', fieldErrors: {} })
      setRecentAttempts((previous) => {
        const entry = {
          id: attempt.id,
          questionId: attempt.questionId,
          correct: attempt.correct,
          submittedAt: attempt.submittedAt,
        }
        return [
          entry,
          ...previous.filter((item) => item.id !== attempt.id),
        ].slice(0, MAX_RECENT_ATTEMPTS)
      })
      loadAdaptive({ resetQuestion: false, filters: appliedFilters })
      if (attempt.correct && masteryAttemptIdRef.current != null) {
        refreshMastery(masteryAttemptIdRef.current)
      }
    } catch (error) {
      if (!activeRef.current) {
        return
      }
      if (error?.status === 401) {
        onUnauthorized()
        return
      }
      setSubmitState({
        status: 'error',
        message: messageFor(error, 'Could not submit the attempt. Please try again.'),
        fieldErrors: fieldErrorsFor(error),
      })
    }
  }

  async function handleConfirmMisconception() {
    if (
      !currentAttempt ||
      !currentAttempt.analysis ||
      currentAttempt.analysis.status !== 'PROPOSED' ||
      confirmState.status === 'submitting'
    ) {
      return
    }
    const proposedKey = currentAttempt.analysis.proposed?.key
    if (!proposedKey) {
      setConfirmState({
        status: 'error',
        message: 'No proposed misconception key is available to confirm.',
        fieldErrors: {},
      })
      return
    }

    const focusIntent = focusIntentRef.current + 1
    focusIntentRef.current = focusIntent
    setConfirmState({ status: 'submitting', message: '', fieldErrors: {} })
    try {
      const updatedAttempt = await confirmAnalysis(currentAttempt.id, proposedKey)
      if (!activeRef.current) {
        return
      }
      setCurrentAttempt(updatedAttempt)
      if (focusIntent === focusIntentRef.current) {
        focusMasteryAttempt(updatedAttempt)
      }
      setConfirmState({ status: 'success', message: '', fieldErrors: {} })
      setRecentDetail((previous) =>
        previous.attemptId === updatedAttempt.id && previous.status === 'success'
          ? { ...previous, data: updatedAttempt }
          : previous,
      )
    } catch (error) {
      if (!activeRef.current) {
        return
      }
      if (error?.status === 401) {
        onUnauthorized()
        return
      }
      setConfirmState({
        status: 'error',
        message: messageFor(error, 'Could not confirm the misconception. Please try again.'),
        fieldErrors: fieldErrorsFor(error),
      })
    }
  }

  async function loadPracticeWeaknesses() {
    setPracticeStatus('loading')
    setPracticeError(null)
    try {
      const data = await getPracticeWeaknesses()
      if (!activeRef.current) return
      setPracticeWeaknesses(Array.isArray(data) ? data : [])
      setPracticeStatus('success')
      setPracticeQuestions([])
      setActivePracticeQuestion(null)
    } catch (error) {
      if (!activeRef.current) return
      if (error?.status === 401) {
        onUnauthorized()
        return
      }
      setPracticeError(messageFor(error, 'Could not load weaknesses.'))
      setPracticeStatus('error')
    }
  }

  async function generatePractice() {
    if (practiceStatus === 'loading') return
    setPracticeStatus('loading')
    setPracticeError(null)
    try {
      const result = await generatePracticeQuestions(3)
      if (!activeRef.current) return
      setPracticeWeaknesses(Array.isArray(result.weaknesses) ? result.weaknesses : [])
      const questions = Array.isArray(result.questions) ? result.questions : []
      setPracticeQuestions(questions)
      if (questions.length > 0) {
        setActivePracticeQuestion(questions[0])
        setPracticeDraft({ answer: '', reasoning: '', confidence: 3 })
      } else {
        setActivePracticeQuestion(null)
      }
      setPracticeStatus('success')
    } catch (error) {
      if (!activeRef.current) return
      if (error?.status === 401) {
        onUnauthorized()
        return
      }
      setPracticeError(messageFor(error, 'Could not generate practice questions.'))
      setPracticeStatus('error')
    }
  }

  async function handlePracticeSubmit() {
    if (!activePracticeQuestion || practiceSubmitState.status === 'submitting') return
    const answer = practiceDraft.answer.trim()
    const reasoning = practiceDraft.reasoning.trim()
    if (!answer || !reasoning) {
      setPracticeSubmitState({
        status: 'error',
        message: 'Add an answer and a short reasoning note before submitting.',
        fieldErrors: {},
      })
      return
    }
    // Record solved: after answering, mark the weakness as worked on
    try {
      await markPracticeSolved(activePracticeQuestion.id)
      if (!activeRef.current) return
      setPracticeSubmitState({ status: 'success', message: 'Answered. Weakness updated.', fieldErrors: {} })
      setPracticeQuestions(practiceQuestions.filter((q) => q.id !== activePracticeQuestion.id))
      setActivePracticeQuestion(
        practiceQuestions.length > 1 ? practiceQuestions.find((q) => q.id !== activePracticeQuestion.id) : null
      )
      setPracticeDraft({ answer: '', reasoning: '', confidence: 3 })
      loadPracticeWeaknesses()
    } catch (error) {
      if (!activeRef.current) return
      setPracticeSubmitState({
        status: 'error',
        message: messageFor(error, 'Could not record practice answer.'),
        fieldErrors: fieldErrorsFor(error),
      })
    }
  }

  async function handleRecallMemory() {
    if (memory.status === 'loading') {
      return
    }
    setMemory({ status: 'loading', data: null, error: null })
    try {
      const data = await getMemoryBriefing()
      if (!activeRef.current) {
        return
      }
      setMemory({ status: 'success', data, error: null })
    } catch (error) {
      if (!activeRef.current) {
        return
      }
      if (error?.status === 401) {
        onUnauthorized()
        return
      }
      if (error?.status === 503) {
        setMemory({ status: 'unavailable', data: null, error: null })
        return
      }
      setMemory({
        status: 'error',
        data: null,
        error: messageFor(error, 'Memory recall could not be loaded.'),
      })
    }
  }

  async function handleSelectRecent(attemptId) {
    const requestId = recentRequestRef.current + 1
    recentRequestRef.current = requestId
    const focusIntent = focusIntentRef.current + 1
    focusIntentRef.current = focusIntent
    clearMasteryFocus()
    setRecentDetail({
      status: 'loading',
      attemptId,
      data: null,
      error: null,
    })
    try {
      const attempt = await getAttempt(attemptId)
      if (!activeRef.current || requestId !== recentRequestRef.current) {
        return
      }
      setRecentDetail({
        status: 'success',
        attemptId,
        data: attempt,
        error: null,
      })
      if (focusIntent === focusIntentRef.current) {
        focusMasteryAttempt(attempt)
      }
    } catch (error) {
      if (!activeRef.current || requestId !== recentRequestRef.current) {
        return
      }
      if (error?.status === 401) {
        onUnauthorized()
        return
      }
      setRecentDetail({
        status: 'error',
        attemptId,
        data: null,
        error: messageFor(error, 'Could not load attempt details.'),
      })
    }
  }

  const submitting = submitState.status === 'submitting'
  const currentAnalysis = currentAttempt?.analysis

  return (
    <div className="workspace">
      <section className="workspace-intro">
        <p className="eyebrow">Student workspace</p>
        <h1>Track your course and performance</h1>
        <p className="lede lede-compact">
          Welcome, {student.displayName}. See how much of your course is done,
          review your own performance, and open your course to browse the
          questions your teachers have added. Choose or change your course from
          your profile.
        </p>
      </section>

      <nav className="dash-tabs student-tabs" aria-label="Student dashboard sections">
        <button
          type="button"
          className={`dash-tab ${activeTab === 'dashboard' ? 'dash-tab-active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
          aria-pressed={activeTab === 'dashboard'}
        >
          Dashboard
        </button>
        <button
          type="button"
          className={`dash-tab ${activeTab === 'profile' ? 'dash-tab-active' : ''}`}
          onClick={() => setActiveTab('profile')}
          aria-pressed={activeTab === 'profile'}
        >
          My profile
        </button>
        <button
          type="button"
          className={`dash-tab ${activeTab === 'practice' ? 'dash-tab-active' : ''}`}
          onClick={() => {
            setActiveTab('practice')
            loadPracticeWeaknesses()
          }}
          aria-pressed={activeTab === 'practice'}
        >
          Practise weaknesses
        </button>
      </nav>

      {activeTab === 'dashboard' && (
        <>
          {openCourse && currentCourse ? (
            <StudentCourseDetail
              course={currentCourse}
              onBack={() => setOpenCourse(false)}
              onUnauthorized={onUnauthorized}
            />
          ) : (
            <>
              <CourseProgress
                course={currentCourse}
                onChooseCourse={() => setActiveTab('profile')}
                onOpenCourse={() => setOpenCourse(true)}
              />
              <StudentPerformance onUnauthorized={onUnauthorized} />
            </>
          )}
        </>
      )}

      {activeTab === 'practice' && (
        <section className="card practice-card" aria-labelledby="practice-title">
          <div className="card-heading">
            <div>
              <p className="eyebrow">Practise your weaknesses</p>
              <h2 id="practice-title">Weakness-based AI practice</h2>
            </div>
          </div>
          {practiceStatus === 'loading' && (
            <div className="state-block state-loading state-compact" role="status">
              <span className="spinner" aria-hidden="true" />
              Loading weaknesses…
            </div>
          )}
          {practiceError && (
            <div className="form-error" role="alert">
              <p>{practiceError}</p>
            </div>
          )}
          {practiceStatus !== 'loading' && practiceQuestions.length === 0 && practiceWeaknesses.length > 0 && (
            <>
              <p className="card-note">
                {practiceWeaknesses.length} confirmed weakness{'s'} found.
                Generate AI practice questions for your weakest topics.
              </p>
              <button
                type="button"
                className="button button-primary"
                onClick={generatePractice}
                disabled={practiceStatus === 'loading'}
              >
                {practiceStatus === 'loading' ? 'Generating…' : 'Generate practice questions'}
              </button>
            </>
          )}
          {practiceStatus !== 'loading' && practiceWeaknesses.length === 0 && practiceQuestions.length === 0 && (
            <div className="state-block state-empty state-compact">
              <p>No confirmed weaknesses yet. Answer questions and confirm misconceptions first.</p>
            </div>
          )}
          {practiceQuestions.length > 0 && (
            <>
              <h3>Practice question</h3>
              <div className="practice-question-card">
                <p>{activePracticeQuestion?.prompt}</p>
                <form className="practice-answer-form" onSubmit={(e) => {
                  e.preventDefault()
                  handlePracticeSubmit()
                }}>
                  <div className="field">
                    <label htmlFor="practice-answer">Your answer</label>
                    <textarea
                      id="practice-answer"
                      value={practiceDraft.answer}
                      onChange={(e) => setPracticeDraft({ ...practiceDraft, answer: e.target.value })}
                      rows={3}
                      disabled={practiceSubmitState.status === 'submitting'}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="practice-reasoning">Reasoning</label>
                    <textarea
                      id="practice-reasoning"
                      value={practiceDraft.reasoning}
                      onChange={(e) => setPracticeDraft({ ...practiceDraft, reasoning: e.target.value })}
                      rows={3}
                      disabled={practiceSubmitState.status === 'submitting'}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="practice-confidence">Confidence</label>
                    <select
                      id="practice-confidence"
                      value={String(practiceDraft.confidence)}
                      onChange={(e) => setPracticeDraft({ ...practiceDraft, confidence: Number(e.target.value) })}
                      disabled={practiceSubmitState.status === 'submitting'}
                    >
                      <option value="1">1</option>
                      <option value="2">2</option>
                      <option value="3">3</option>
                      <option value="4">4</option>
                      <option value="5">5</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={practiceSubmitState.status === 'submitting'}
                  >
                    {practiceSubmitState.status === 'submitting' ? 'Submitting…' : 'Submit & mark weakness worked on'}
                  </button>
                  {practiceSubmitState.status === 'error' && (
                    <div className="form-error" role="alert">
                      <p>{practiceSubmitState.message}</p>
                    </div>
                  )}
                  {practiceSubmitState.status === 'success' && (
                    <div className="banner banner-info" role="status">
                      <p>{practiceSubmitState.message}</p>
                    </div>
                  )}
                </form>
              </div>
              {activePracticeQuestion && (
                <div className="practice-meta">
                  <span className="meta-tag">Topic: {activePracticeQuestion.primaryMisconceptionKey}</span>
                  <span className="meta-tag">Difficulty: {activePracticeQuestion.difficulty}</span>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {activeTab === 'profile' && (
        <StudentProfile
          profile={profileState.data}
          status={profileState.status}
          error={profileState.error}
          onRetry={loadProfile}
          onUnauthorized={onUnauthorized}
          onProfileChange={handleProfileChange}
          onGoDashboard={() => setActiveTab('dashboard')}
          onOpenCourse={() => {
            setActiveTab('dashboard')
            setOpenCourse(true)
          }}
        />
      )}
    </div>
  )
}

function TeacherWorkspace({ teacher, onUnauthorized }) {
  const [filters, setFilters] = useState({ topic: '', exam: '' })
  const [appliedFilters, setAppliedFilters] = useState({ topic: '', exam: '' })
  const [status, setStatus] = useState('loading')
  const [analytics, setAnalytics] = useState(null)
  const [error, setError] = useState(null)
  const [activeTab, setActiveTab] = useState('overview')
  const [openCourse, setOpenCourse] = useState(null)
  const activeRef = useRef(true)
  const requestRef = useRef(0)

  function selectTab(tab) {
    setOpenCourse(null)
    setActiveTab(tab)
  }

  async function loadAnalytics(requestFilters) {
    const requestId = requestRef.current + 1
    requestRef.current = requestId
    setStatus('loading')
    setError(null)
    setAnalytics(null)
    try {
      const result = await getTeacherMisconceptionAnalytics(requestFilters)
      if (!activeRef.current || requestId !== requestRef.current) {
        return
      }
      setAnalytics(result)
      setStatus('success')
    } catch (requestError) {
      if (!activeRef.current || requestId !== requestRef.current) {
        return
      }
      if (requestError?.status === 401) {
        onUnauthorized()
        return
      }
      setError(requestError)
      setStatus('error')
    }
  }

  useEffect(() => {
    activeRef.current = true
    loadAnalytics(appliedFilters)
    return () => {
      activeRef.current = false
      requestRef.current += 1
    }
    // The initial analytics load intentionally runs once for the mounted teacher workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleFilterSubmit(event) {
    event.preventDefault()
    const nextFilters = {
      topic: filters.topic.trim(),
      exam: filters.exam.trim(),
    }
    setAppliedFilters(nextFilters)
    loadAnalytics(nextFilters)
  }

  function handleClearFilters() {
    const clearedFilters = { topic: '', exam: '' }
    setFilters(clearedFilters)
    setAppliedFilters(clearedFilters)
    loadAnalytics(clearedFilters)
  }

  const loading = status === 'loading'
  const summary = analytics?.summary
  const misconceptions = analytics?.misconceptions || []
  const topMisconceptions = summary?.mostFrequentMisconceptions || []
  const hasFilters = Boolean(appliedFilters.topic || appliedFilters.exam)
  const maxAffectedStudents = misconceptions.reduce(
    (maximum, item) => Math.max(maximum, item.affectedStudentCount || 0),
    0,
  )

  return (
    <div className="workspace teacher-workspace">
      <section className="workspace-intro">
        <p className="eyebrow">Teacher dashboard</p>
        <h1>Manage questions and review every student</h1>
        <p className="lede lede-compact">
          Welcome, {teacher.displayName}. Start on Overview to see every course
          you teach, its completed and remaining time, and its top 3 students.
          Then inspect students, rankings, courses (with their own question
          banks) and misconception trends.
        </p>
      </section>

      <nav className="dash-tabs" aria-label="Teacher dashboard sections">
        <button
          type="button"
          className={`dash-tab ${activeTab === 'overview' ? 'dash-tab-active' : ''}`}
          onClick={() => selectTab('overview')}
          aria-pressed={activeTab === 'overview'}
        >
          Overview
        </button>
        <button
          type="button"
          className={`dash-tab ${activeTab === 'students' ? 'dash-tab-active' : ''}`}
          onClick={() => selectTab('students')}
          aria-pressed={activeTab === 'students'}
        >
          Students
        </button>
        <button
          type="button"
          className={`dash-tab ${activeTab === 'rankings' ? 'dash-tab-active' : ''}`}
          onClick={() => selectTab('rankings')}
          aria-pressed={activeTab === 'rankings'}
        >
          Rankings
        </button>
        <button
          type="button"
          className={`dash-tab ${activeTab === 'courses' ? 'dash-tab-active' : ''}`}
          onClick={() => selectTab('courses')}
          aria-pressed={activeTab === 'courses'}
        >
          Courses
        </button>
        <button
          type="button"
          className={`dash-tab ${activeTab === 'trends' ? 'dash-tab-active' : ''}`}
          onClick={() => selectTab('trends')}
          aria-pressed={activeTab === 'trends'}
        >
          Misconception trends
        </button>
      </nav>

      {openCourse && (
        <TeacherCourseDetail
          course={openCourse}
          onBack={() => setOpenCourse(null)}
          onUnauthorized={onUnauthorized}
          backLabel="Back to overview"
        />
      )}

      {!openCourse && activeTab === 'overview' && (
        <TeacherOverview
          teacher={teacher}
          onUnauthorized={onUnauthorized}
          onOpenCourse={setOpenCourse}
        />
      )}

      {!openCourse && activeTab === 'students' && (
        <TeacherStudents onUnauthorized={onUnauthorized} />
      )}

      {!openCourse && activeTab === 'rankings' && (
        <TeacherRankings onUnauthorized={onUnauthorized} />
      )}

      {!openCourse && activeTab === 'courses' && (
        <TeacherCourses onUnauthorized={onUnauthorized} />
      )}

      {!openCourse && activeTab === 'trends' && (
        <>
      <section className="card teacher-filter-card" aria-labelledby="teacher-filter-title">
        <div className="card-heading">
          <div>
            <p className="eyebrow">Read-only view</p>
            <h2 id="teacher-filter-title">Filter confirmed trends</h2>
          </div>
          <span className="count-chip">Confirmed only</span>
        </div>
        <form
          className="filters-form teacher-filters"
          onSubmit={handleFilterSubmit}
          aria-label="Teacher analytics filters"
        >
          <div className="field">
            <label htmlFor="teacher-topic">Topic</label>
            <input
              id="teacher-topic"
              type="text"
              value={filters.topic}
              onChange={(event) =>
                setFilters((previous) => ({
                  ...previous,
                  topic: event.target.value,
                }))
              }
              placeholder="e.g. Arithmetic"
              autoComplete="off"
            />
          </div>
          <div className="field">
            <label htmlFor="teacher-exam">Exam</label>
            <input
              id="teacher-exam"
              type="text"
              value={filters.exam}
              onChange={(event) =>
                setFilters((previous) => ({
                  ...previous,
                  exam: event.target.value,
                }))
              }
              placeholder="e.g. JEE_ADVANCED"
              autoComplete="off"
            />
          </div>
          <button
            className="button button-primary"
            type="submit"
            disabled={loading}
          >
            {loading ? 'Loading…' : 'Apply filters'}
          </button>
          <button
            className="button button-secondary"
            type="button"
            onClick={handleClearFilters}
            disabled={loading}
          >
            Clear filters
          </button>
        </form>
        <p className="form-hint">
          Filters are case-insensitive. All statistics come from persisted
          confirmed misconception records; proposed analyses are excluded.
        </p>
      </section>

      {loading && (
        <div className="state-block state-loading" role="status">
          <span className="spinner" aria-hidden="true" />
          Loading classroom misconception analytics…
        </div>
      )}

      {status === 'error' && (
        <div className="state-block state-error" role="alert">
          <strong>Could not load teacher analytics.</strong>
          <p>{messageFor(error, 'Please try again.')}</p>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => loadAnalytics(appliedFilters)}
          >
            Retry
          </button>
        </div>
      )}

      {status === 'success' && analytics && (
        <>
          <section
            className="teacher-summary-grid"
            aria-label="Class misconception summary"
          >
            <article className="card teacher-metric">
              <p className="eyebrow">Affected students</p>
              <strong>{summary.totalAffectedStudents}</strong>
              <p>
                Distinct students with at least one matching confirmed
                misconception.
              </p>
            </article>
            <article className="card teacher-metric">
              <p className="eyebrow">Confirmed records</p>
              <strong>{summary.totalConfirmedRecords}</strong>
              <p>
                Confirmed records in this view. Proposed records are never
                counted.
              </p>
            </article>
            <article className="card teacher-metric">
              <p className="eyebrow">Concept patterns</p>
              <strong>{misconceptions.length}</strong>
              <p>Misconception and question-context groups in this view.</p>
            </article>
          </section>

          {misconceptions.length === 0 ? (
            <section className="card" aria-labelledby="teacher-empty-title">
              <div className="card-heading">
                <div>
                  <p className="eyebrow">Ranked misconceptions</p>
                  <h2 id="teacher-empty-title">No confirmed trends to show</h2>
                </div>
              </div>
              <div className="state-block state-empty">
                <strong>
                  {hasFilters
                    ? 'No confirmed misconceptions match these filters.'
                    : 'No confirmed misconceptions have been recorded yet.'}
                </strong>
                <p>
                  {hasFilters
                    ? 'Adjust or clear the topic and exam filters to inspect other confirmed records.'
                    : 'Once students confirm incorrect-answer analyses, aggregated classroom trends will appear here.'}
                </p>
                {hasFilters && (
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={handleClearFilters}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </section>
          ) : (
            <div className="teacher-grid">
              <section
                className="card"
                aria-labelledby="teacher-ranked-title"
              >
                <div className="card-heading">
                  <div>
                    <p className="eyebrow">Ranked misconceptions</p>
                    <h2 id="teacher-ranked-title">Concepts needing attention</h2>
                  </div>
                  <span className="count-chip">
                    {misconceptions.length} pattern
                    {misconceptions.length === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="card-note">
                  Grouped by misconception and originating question context,
                  ranked by distinct affected students and then confirmed record
                  count.
                </p>
                <ol className="teacher-ranked-list">
                  {misconceptions.map((item, index) => {
                    const barWidth =
                      maxAffectedStudents > 0
                        ? Math.round(
                            (item.affectedStudentCount / maxAffectedStudents) *
                              100,
                          )
                        : 0
                    return (
                      <li
                        className="teacher-ranked-item"
                        key={`${item.misconceptionKey}-${item.topic}-${item.exam}`}
                      >
                        <span className="teacher-rank-number" aria-hidden="true">
                          {index + 1}
                        </span>
                        <div className="teacher-item-body">
                          <div className="teacher-item-heading">
                            <div>
                              <h3>{item.label}</h3>
                              <span className="teacher-key">
                                {item.misconceptionKey}
                              </span>
                            </div>
                            <div className="meta-tags">
                              <span className="meta-tag">{item.topic}</span>
                              <span className="meta-tag">{item.exam}</span>
                            </div>
                          </div>
                          <div className="teacher-bar-track" aria-hidden="true">
                            <span
                              className="teacher-bar-fill"
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                          <dl className="teacher-item-stats">
                            <div>
                              <dt>Affected students</dt>
                              <dd>
                                {item.affectedStudentCount} distinct student
                                {item.affectedStudentCount === 1 ? '' : 's'}
                              </dd>
                            </div>
                            <div>
                              <dt>Confirmed records</dt>
                              <dd>
                                {item.confirmedRecordCount} confirmed record
                                {item.confirmedRecordCount === 1 ? '' : 's'}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </section>

              <aside className="column-stack">
                <section className="card" aria-labelledby="teacher-top-title">
                  <div className="card-heading">
                    <div>
                      <p className="eyebrow">Priority focus</p>
                      <h2 id="teacher-top-title">Most frequently reported</h2>
                    </div>
                  </div>
                  <p className="card-note">
                    Top confirmed misconceptions by distinct affected students.
                  </p>
                  <ol className="teacher-top-list">
                    {topMisconceptions.map((item, index) => (
                      <li
                        className="teacher-top-item"
                        key={`${item.misconceptionKey}-${item.topic}-${item.exam}`}
                      >
                        <span className="teacher-top-rank" aria-hidden="true">
                          {index + 1}
                        </span>
                        <div className="teacher-top-body">
                          <strong>{item.label}</strong>
                          <span className="teacher-key">
                            {item.misconceptionKey}
                          </span>
                          <div className="meta-tags">
                            <span className="meta-tag">{item.topic}</span>
                            <span className="meta-tag">{item.exam}</span>
                          </div>
                        </div>
                        <div className="teacher-top-count">
                          <strong>{item.affectedStudentCount}</strong>
                          <span>
                            student
                            {item.affectedStudentCount === 1 ? '' : 's'}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ol>
                </section>

                <section
                  className="card teacher-source-card"
                  aria-labelledby="teacher-source-title"
                >
                  <p className="eyebrow">Data source</p>
                  <h2 id="teacher-source-title">Confirmed records only</h2>
                  <p className="card-note">
                    Aggregated from local PostgreSQL confirmed misconception
                    records joined to their originating questions. No usernames,
                    student IDs, private reasoning, session data, or Geniffy
                    memory text are included.
                  </p>
                </section>
              </aside>
            </div>
          )}
        </>
      )}
        </>
      )}
    </div>
  )
}

function App() {
  const [health, setHealth] = useState({
    state: 'loading',
    data: null,
    message: '',
  })
  const [session, setSession] = useState({
    state: 'loading',
    student: null,
    notice: '',
    error: '',
  })
  const [loginUsername, setLoginUsername] = useState(DEMO_ACCOUNTS[0].username)
  const [loginState, setLoginState] = useState({
    submitting: false,
    error: null,
  })
  const [logoutState, setLogoutState] = useState({
    submitting: false,
    error: null,
  })

  useEffect(() => {
    let cancelled = false
    getHealth()
      .then((data) => {
        if (!cancelled) {
          setHealth({ state: 'ok', data, message: '' })
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setHealth({
            state: 'error',
            data: null,
            message: messageFor(error, 'Backend health check failed.'),
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  const loadSession = useCallback(async () => {
    setSession({ state: 'loading', student: null, notice: '', error: '' })
    try {
      const student = await getMe()
      setSession({
        state: 'authenticated',
        student,
        notice: '',
        error: '',
      })
    } catch (error) {
      if (error?.status === 401) {
        setSession({
          state: 'unauthenticated',
          student: null,
          notice: '',
          error: '',
        })
      } else {
        setSession({
          state: 'error',
          student: null,
          notice: '',
          error: messageFor(error, 'Unable to check your demo session.'),
        })
      }
    }
  }, [])

  useEffect(() => {
    loadSession()
  }, [loadSession])

  async function handleLogin(event) {
    event.preventDefault()
    if (loginState.submitting) {
      return
    }
    setLoginState({ submitting: true, error: null })
    try {
      const student = await demoLogin(loginUsername)
      setLoginState({ submitting: false, error: null })
      setLogoutState({ submitting: false, error: null })
      setSession({
        state: 'authenticated',
        student,
        notice: '',
        error: '',
      })
    } catch (error) {
      setLoginState({ submitting: false, error })
    }
  }

  async function handleLogout() {
    if (logoutState.submitting) {
      return
    }
    setLogoutState({ submitting: true, error: null })
    try {
      await demoLogout()
      setLogoutState({ submitting: false, error: null })
      setSession({
        state: 'unauthenticated',
        student: null,
        notice: 'Signed out. Sign in again to start a fresh demo session.',
        error: '',
      })
    } catch (error) {
      if (error?.status === 401) {
        setLogoutState({ submitting: false, error: null })
        setSession({
          state: 'unauthenticated',
          student: null,
          notice: 'Your demo session ended. Sign in again to continue.',
          error: '',
        })
        return
      }
      setLogoutState({ submitting: false, error })
    }
  }

  function handleUnauthorized() {
    setLogoutState({ submitting: false, error: null })
    setSession({
      state: 'unauthenticated',
      student: null,
      notice: 'Your demo session expired. Please sign in again.',
      error: '',
    })
  }

  const teacherSession = session.student?.role === 'TEACHER'

  return (
    <div className="page-shell">
      <header className="topbar">
        <div className="brand" aria-label="MistakeMap demo">
          <span className="brand-mark" aria-hidden="true">
            M
          </span>
          <span className="brand-text">
            <strong>MistakeMap</strong>
            <span>{teacherSession ? 'Teacher dashboard' : 'Student dashboard'}</span>
          </span>
        </div>

        <div className="topbar-actions">
          <BackendStatus health={health} />
          {session.state === 'authenticated' && session.student && (
            <>
              <div className="student-chip">
                <span>{teacherSession ? 'Teacher' : 'Signed in'}</span>
                <strong>{session.student.displayName}</strong>
              </div>
              <button
                className="button button-ghost button-small"
                type="button"
                onClick={handleLogout}
                disabled={logoutState.submitting}
              >
                {logoutState.submitting ? 'Signing out…' : 'Log out'}
              </button>
            </>
          )}
        </div>
      </header>

      {logoutState.error && (
        <div className="banner banner-error" role="alert">
          Could not log out: {messageFor(logoutState.error, 'please try again.')}
        </div>
      )}

      <main className="main-content">
        {session.state === 'loading' && (
          <section className="card center-card" role="status">
            <span className="spinner" aria-hidden="true" />
            <h1>Restoring your demo session…</h1>
            <p className="card-note">Checking for an existing backend session.</p>
          </section>
        )}

        {session.state === 'error' && (
          <section className="card center-card" role="alert">
            <p className="eyebrow">Session check failed</p>
            <h1>We could not check your demo session.</h1>
            <p className="card-note">{session.error}</p>
            <button className="button button-primary" type="button" onClick={loadSession}>
              Retry session check
            </button>
          </section>
        )}

        {session.state === 'unauthenticated' && (
          <LoginView
            username={loginUsername}
            onUsernameChange={setLoginUsername}
            onSubmit={handleLogin}
            submitting={loginState.submitting}
            error={loginState.error}
            notice={session.notice}
          />
        )}

        {session.state === 'authenticated' && session.student && (
          teacherSession ? (
            <TeacherWorkspace
              key={session.student.username}
              teacher={session.student}
              onUnauthorized={handleUnauthorized}
            />
          ) : (
            <StudentWorkspace
              key={session.student.username}
              student={session.student}
              onUnauthorized={handleUnauthorized}
            />
          )
        )}
      </main>

      <footer>
        <span>
          {teacherSession ? 'MistakeMap teacher dashboard' : 'MistakeMap student dashboard'}
        </span>
        <span>
          {teacherSession
            ? 'Teachers create questions and review every student dashboard, plus class-wide misconception trends.'
            : 'Demo accounts and synthetic data only. Each student sees only their own performance dashboard.'}
        </span>
      </footer>
    </div>
  )
}

export default App
