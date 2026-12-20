export class ApiError extends Error {
  constructor({ message, status, error, fieldErrors, timestamp }) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.error = error || ''
    this.fieldErrors = fieldErrors || {}
    this.timestamp = timestamp || null
  }
}

function buildQuery(params = {}) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null) {
      return
    }
    const normalized = String(value).trim()
    if (normalized === '') {
      return
    }
    search.set(key, normalized)
  })
  const query = search.toString()
  return query ? `?${query}` : ''
}

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? ''

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const requestHeaders = { Accept: 'application/json', ...headers }
  const init = {
    method,
    credentials: 'include',
    headers: requestHeaders,
  }

  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }

  let response
  try {
    response = await fetch(API_BASE + path, init)
  } catch {
    throw new ApiError({
      status: 0,
      error: 'Network error',
      message: 'Could not reach the backend. Check that it is running and try again.',
    })
  }

  if (response.status === 204) {
    return null
  }

  const text = await response.text()
  let payload = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = null
    }
  }

  if (!response.ok) {
    const fallbackMessage = `Request failed (${response.status}${
      response.statusText ? ` ${response.statusText}` : ''
    })`
    const message =
      payload &&
      typeof payload === 'object' &&
      typeof payload.message === 'string' &&
      payload.message.trim()
        ? payload.message
        : fallbackMessage
    const fieldErrors =
      payload &&
      typeof payload === 'object' &&
      payload.fieldErrors &&
      typeof payload.fieldErrors === 'object'
        ? payload.fieldErrors
        : {}
    throw new ApiError({
      status: response.status,
      error: payload && typeof payload === 'object' ? payload.error : '',
      message,
      fieldErrors,
      timestamp: payload && typeof payload === 'object' ? payload.timestamp : null,
    })
  }

  return payload
}

export function getHealth() {
  return request('/api/health')
}

export function demoLogin(username) {
  return request('/api/v1/auth/demo-login', {
    method: 'POST',
    body: { username },
  })
}

export function getMe() {
  return request('/api/v1/auth/me')
}

export function demoLogout() {
  return request('/api/v1/auth/demo-logout', { method: 'POST' })
}

export function listQuestions({ exam, topic, limit } = {}) {
  return request(`/api/v1/questions${buildQuery({ exam, topic, limit })}`)
}

export function listAdaptiveQuestions({ exam, topic, limit } = {}) {
  return request(`/api/v1/questions/adaptive${buildQuery({ exam, topic, limit })}`)
}

export function submitAttempt(payload, idempotencyKey) {
  const headers = {}
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey
  }
  return request('/api/v1/attempts', {
    method: 'POST',
    body: payload,
    headers,
  })
}

export function getAttempt(attemptId) {
  return request(`/api/v1/attempts/${encodeURIComponent(String(attemptId))}`)
}

export function confirmAnalysis(attemptId, confirmedMisconceptionKey) {
  return request(
    `/api/v1/attempts/${encodeURIComponent(String(attemptId))}/confirm-analysis`,
    {
      method: 'POST',
      body: { confirmedMisconceptionKey },
    },
  )
}

export function getMemoryBriefing() {
  return request('/api/v1/memory/briefing')
}

export function getTeacherMisconceptionAnalytics({ topic, exam } = {}) {
  return request(
    `/api/v1/teacher/analytics/misconceptions${buildQuery({ topic, exam })}`,
  )
}

export function getMyPerformance() {
  return request('/api/v1/students/me/performance')
}

export function getTeacherStudents(courseId) {
  return request(`/api/v1/teacher/students${buildQuery({ courseId })}`)
}

export function getTeacherStudentPerformance(studentId) {
  return request(
    `/api/v1/teacher/students/${encodeURIComponent(String(studentId))}/performance`,
  )
}

export function listCourses() {
  return request('/api/v1/courses')
}

export function getMyProfile() {
  return request('/api/v1/students/me/profile')
}

export function assignMyCourse(courseId) {
  return request('/api/v1/students/me/course', {
    method: 'PUT',
    body: { courseId },
  })
}

export function listTeacherCourses() {
  return request('/api/v1/teacher/courses')
}

export function createTeacherCourse(payload) {
  return request('/api/v1/teacher/courses', {
    method: 'POST',
    body: payload,
  })
}

export function updateTeacherCourse(courseId, payload) {
  return request(`/api/v1/teacher/courses/${encodeURIComponent(String(courseId))}`, {
    method: 'PUT',
    body: payload,
  })
}

export function getMyCourseQuestions() {
  return request('/api/v1/students/me/course/questions')
}

export function listTeacherCourseQuestions(courseId) {
  return request(
    `/api/v1/teacher/courses/${encodeURIComponent(String(courseId))}/questions`,
  )
}

export function createTeacherCourseQuestion(courseId, payload) {
  return request(
    `/api/v1/teacher/courses/${encodeURIComponent(String(courseId))}/questions`,
    {
      method: 'POST',
      body: payload,
    },
  )
}

export function generateAiQuestionVariant(courseId, questionId, studentId) {
  return request(
    `/api/v1/teacher/courses/${encodeURIComponent(String(courseId))}/questions/${encodeURIComponent(String(questionId))}/ai-variant`,
    {
      method: 'POST',
      body: { studentId },
    },
  )
}

export function getPracticeWeaknesses() {
  return request('/api/v1/students/me/practice/weaknesses')
}

export function generatePracticeQuestions(count = 3) {
  return request(`/api/v1/students/me/practice/generate?count=${count}`, {
    method: 'POST',
  })
}

export function markPracticeSolved(questionId) {
  return request(
    `/api/v1/students/me/practice/${encodeURIComponent(String(questionId))}/solved`,
    { method: 'POST' },
  )
}
