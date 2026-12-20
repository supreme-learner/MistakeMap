package com.mistakemap.ai;

import com.mistakemap.attempt.Attempt;
import com.mistakemap.attempt.AttemptRepository;
import com.mistakemap.auth.AppUser;
import com.mistakemap.auth.AppUserRepository;
import com.mistakemap.auth.UserRole;
import com.mistakemap.catalog.MisconceptionCatalog;
import com.mistakemap.catalog.MisconceptionCatalogRepository;
import com.mistakemap.catalog.Question;
import com.mistakemap.catalog.QuestionRepository;
import com.mistakemap.catalog.QuestionVisibility;
import com.mistakemap.catalog.TeacherQuestionResponse;
import com.mistakemap.catalog.TeacherQuestionService;
import com.mistakemap.course.Course;
import com.mistakemap.course.CourseService;
import com.mistakemap.performance.MisconceptionPerformance;
import com.mistakemap.performance.StudentPerformanceResponse;
import com.mistakemap.performance.StudentPerformanceService;
import com.mistakemap.web.ApiException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
public class AiQuestionService {

    private static final Logger logger = LoggerFactory.getLogger(AiQuestionService.class);
    private static final int RECENT_ATTEMPT_LIMIT = 6;
    private static final String SYSTEM_PROMPT = """
            You are an expert exam question writer for MistakeMap.
            Create one brand-new multiple-choice question tailored to a specific student's mistakes.
            Always return a single valid JSON object and no markdown, no code fences, no extra text.
            """;
    private static final String ENRICH_SYSTEM_PROMPT = """
            You are an expert exam author and misconception analyst for MistakeMap.
            Given a teacher's question, write the worked explanation and identify the primary misconception it tests.
            Always return a single valid JSON object and no markdown, no code fences, no extra text.
            """;

    private final AiClient aiClient;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final QuestionRepository questionRepository;
    private final AppUserRepository userRepository;
    private final MisconceptionCatalogRepository catalogRepository;
    private final StudentPerformanceService performanceService;
    private final AttemptRepository attemptRepository;
    private final CourseService courseService;
    private final TransactionTemplate readTransaction;
    private final TransactionTemplate writeTransaction;

    public AiQuestionService(
            AiClient aiClient,
            QuestionRepository questionRepository,
            AppUserRepository userRepository,
            MisconceptionCatalogRepository catalogRepository,
            StudentPerformanceService performanceService,
            AttemptRepository attemptRepository,
            CourseService courseService,
            PlatformTransactionManager transactionManager
    ) {
        this.aiClient = aiClient;
        this.questionRepository = questionRepository;
        this.userRepository = userRepository;
        this.catalogRepository = catalogRepository;
        this.performanceService = performanceService;
        this.attemptRepository = attemptRepository;
        this.courseService = courseService;
        this.readTransaction = new TransactionTemplate(transactionManager);
        this.readTransaction.setReadOnly(true);
        this.writeTransaction = new TransactionTemplate(transactionManager);
    }

    public TeacherQuestionResponse generateVariant(
            AppUser teacher,
            Long courseId,
            Long questionId,
            Long studentId
    ) {
        if (!aiClient.isConfigured()) {
            throw new ApiException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "AI is not configured. Add AI_API_KEY (and optionally AI_MODEL/AI_BASE_URL) to .env and restart the backend."
            );
        }

        VariantContext context = readTransaction.execute(status ->
                loadContext(teacher, courseId, questionId, studentId)
        );
        if (context == null) {
            throw new IllegalStateException("Could not load AI variant context");
        }

        String rawResponse = aiClient.chat(SYSTEM_PROMPT, context.userPrompt());
        AiQuestionDraft draft = parseDraft(
                rawResponse,
                context.baseDifficulty(),
                context.questionId()
        );

        TeacherQuestionResponse response = writeTransaction.execute(status ->
                persistVariant(teacher, context, draft)
        );
        if (response == null) {
            throw new IllegalStateException("Could not persist AI variant");
        }
        return response;
    }

    private VariantContext loadContext(
            AppUser teacher,
            Long courseId,
            Long questionId,
            Long studentId
    ) {
        Course course = courseService.requireOwnedCourse(teacher, courseId);
        Question baseQuestion = questionRepository.findById(questionId)
                .filter(question -> courseId.equals(question.getCourseId()))
                .orElseThrow(() -> new ApiException(
                        HttpStatus.NOT_FOUND,
                        "Question not found in this course"
                ));
        AppUser student = userRepository.findById(studentId)
                .filter(user -> user.getRole() == UserRole.STUDENT)
                .orElseThrow(() -> new ApiException(
                        HttpStatus.NOT_FOUND,
                        "Student not found"
                ));
        if (student.getCourseId() == null || !courseId.equals(student.getCourseId())) {
            throw new ApiException(
                    HttpStatus.BAD_REQUEST,
                    "Student is not subscribed to this course"
            );
        }

        StudentPerformanceResponse performance = performanceService.describe(student);
        List<Attempt> recentAttempts = attemptRepository.findRecentByStudentId(
                studentId,
                PageRequest.of(0, RECENT_ATTEMPT_LIMIT)
        );
        String userPrompt = buildUserPrompt(
                course,
                baseQuestion,
                student,
                performance,
                recentAttempts
        );
        return new VariantContext(
                courseId,
                questionId,
                studentId,
                baseQuestion.getDifficulty(),
                baseQuestion.getPrimaryMisconceptionKey(),
                userPrompt
        );
    }

    private TeacherQuestionResponse persistVariant(
            AppUser teacher,
            VariantContext context,
            AiQuestionDraft draft
    ) {
        courseService.requireOwnedCourse(teacher, context.courseId());
        Question baseQuestion = questionRepository.findById(context.questionId())
                .filter(question -> context.courseId().equals(question.getCourseId()))
                .orElseThrow(() -> new ApiException(
                        HttpStatus.NOT_FOUND,
                        "Question not found in this course"
                ));
        AppUser student = userRepository.findById(context.studentId())
                .filter(user -> user.getRole() == UserRole.STUDENT)
                .orElseThrow(() -> new ApiException(
                        HttpStatus.NOT_FOUND,
                        "Student not found"
                ));
        if (student.getCourseId() == null
                || !context.courseId().equals(student.getCourseId())) {
            throw new ApiException(
                    HttpStatus.BAD_REQUEST,
                    "Student is not subscribed to this course"
            );
        }

        String misconceptionKey = resolveMisconceptionKey(
                draft.misconceptionKey(),
                context.baseMisconceptionKey()
        );
        MisconceptionCatalog misconception = catalogRepository.findById(misconceptionKey)
                .orElseThrow(() -> new ApiException(
                        HttpStatus.BAD_REQUEST,
                        "Unknown misconception key: " + misconceptionKey
                ));
        List<String> options = draft.options();
        Question variant = new Question(
                "ai-" + UUID.randomUUID(),
                baseQuestion.getExam(),
                baseQuestion.getTopic(),
                baseQuestion.getSubtopic(),
                draft.difficulty(),
                draft.prompt(),
                "MCQ",
                options.get(draft.correctOptionIndex()),
                draft.explanation(),
                misconception.getKey(),
                true,
                QuestionVisibility.RESTRICTED,
                teacher.getId(),
                context.courseId(),
                options.get(0),
                options.get(1),
                options.get(2),
                options.get(3),
                baseQuestion.getId(),
                context.studentId(),
                true,
                false,
                draft.rationale()
        );
        variant.addTargetMisconception(misconception);
        questionRepository.save(variant);
        return TeacherQuestionResponse.from(variant);
    }

    public QuestionEnrichment enrichQuestion(
            String prompt,
            List<String> options,
            String correctAnswer,
            String topic,
            String subtopic,
            String difficulty
    ) {
        if (!aiClient.isConfigured()) {
            throw new ApiException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "AI is not configured. Add AI_API_KEY (and optionally AI_MODEL/AI_BASE_URL) to .env and restart the backend so it can write the explanation."
            );
        }
        StringBuilder builder = new StringBuilder();
        builder.append("Teacher's question:\n");
        builder.append("Topic: ").append(topic)
                .append(" | Subtopic: ").append(subtopic)
                .append(" | Difficulty: ").append(difficulty).append("\n");
        builder.append("Prompt: ").append(prompt).append("\n");
        if (!options.isEmpty()) {
            builder.append("Options:\n");
            for (int index = 0; index < options.size(); index++) {
                builder.append((char) ('A' + index)).append(") ")
                        .append(options.get(index)).append("\n");
            }
        }
        builder.append("Correct answer: ").append(correctAnswer).append("\n\n");
        builder.append("Allowed misconception keys (choose the best one, or general.unclassified_error if none fit):\n");
        for (MisconceptionCatalog catalog : catalogRepository.findAll()) {
            builder.append("- ").append(catalog.getKey())
                    .append(": ").append(catalog.getLabel()).append("\n");
        }
        builder.append("""

                TASK:
                - Write a clear, concise worked explanation (2-5 sentences) that shows why the correct answer is right and, when useful, why a likely wrong option is wrong.
                - Use plain text math (for example 1/4 + 1/5 = 9/20, sqrt(x), x^2) instead of LaTeX.
                - Identify the single primary misconception this question tests, using exactly one allowed misconception key.
                - Return JSON with exactly these fields:
                {
                  "explanation": "worked reasoning",
                  "misconceptionKey": "allowed.key"
                }
                """);
        String rawResponse = aiClient.chat(ENRICH_SYSTEM_PROMPT, builder.toString());
        return parseEnrichment(rawResponse);
    }

    private QuestionEnrichment parseEnrichment(String rawResponse) {
        if (rawResponse == null || rawResponse.isBlank()) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "AI returned an empty explanation. Try again.");
        }
        String json = rawResponse.strip();
        int start = json.indexOf('{');
        int end = json.lastIndexOf('}');
        if (start < 0 || end <= start) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "AI returned an invalid explanation. Try again.");
        }
        try {
            JsonNode node = objectMapper.readTree(json.substring(start, end + 1));
            String explanation = text(node, "explanation");
            if (explanation == null || explanation.isBlank()) {
                throw new IllegalArgumentException("explanation is required");
            }
            String key = resolveMisconceptionKey(
                    text(node, "misconceptionKey"),
                    TeacherQuestionService.DEFAULT_MISCONCEPTION_KEY
            );
            return new QuestionEnrichment(explanation.strip(), key);
        } catch (ApiException exception) {
            throw exception;
        } catch (Exception exception) {
            logger.warn(
                    "AI returned unparseable explanation JSON ({})",
                    exception.getClass().getSimpleName()
            );
            throw new ApiException(
                    HttpStatus.BAD_GATEWAY,
                    "AI returned an invalid explanation. Try again."
            );
        }
    }

    private String buildUserPrompt(
            Course course,
            Question base,
            AppUser student,
            StudentPerformanceResponse performance,
            List<Attempt> recentAttempts
    ) {
        StringBuilder builder = new StringBuilder();
        builder.append("Course: ").append(course.getName())
                .append(" (exam: ").append(course.getExam()).append(")\n\n");
        builder.append("BASE QUESTION CREATED BY TEACHER:\n");
        builder.append("Topic: ").append(base.getTopic())
                .append(" | Subtopic: ").append(base.getSubtopic())
                .append(" | Difficulty: ").append(base.getDifficulty()).append("\n");
        builder.append("Prompt: ").append(base.getPrompt()).append("\n");
        if (!base.getOptions().isEmpty()) {
            builder.append("Options: ").append(base.getOptions()).append("\n");
            builder.append("Correct answer: ").append(base.getCorrectAnswer()).append("\n");
        } else {
            builder.append("Correct answer: ").append(base.getCorrectAnswer()).append("\n");
        }
        builder.append("Explanation: ").append(base.getExplanation()).append("\n");
        builder.append("Primary misconception key: ")
                .append(base.getPrimaryMisconceptionKey()).append("\n\n");

        builder.append("STUDENT MISTAKE PROFILE:\n");
        builder.append("Student: ").append(student.getDisplayName())
                .append(" (@").append(student.getUsername()).append(")\n");
        builder.append("Overall accuracy: ")
                .append(performance.accuracyPercent()).append("% (")
                .append(performance.correctAttempts()).append(" correct / ")
                .append(performance.incorrectAttempts()).append(" incorrect)\n");
        builder.append("Average confidence: ")
                .append(performance.averageConfidence()).append("/5\n");
        builder.append("Average time per question: ")
                .append(performance.averageTimeTakenSeconds()).append("s\n");

        List<MisconceptionPerformance> misconceptions = performance.misconceptions();
        if (misconceptions.isEmpty()) {
            builder.append("Confirmed conceptual misconceptions: none confirmed yet.\n");
        } else {
            builder.append("Confirmed conceptual misconceptions (weak areas):\n");
            for (MisconceptionPerformance item : misconceptions) {
                builder.append("- ").append(item.label())
                        .append(" [").append(item.misconceptionKey()).append("] x")
                        .append(item.confirmedCount()).append(" (status: ")
                        .append(item.masteryStatus()).append(")\n");
            }
        }

        builder.append("\nRecent attempts:\n");
        if (recentAttempts.isEmpty()) {
            builder.append("- No attempts yet.\n");
        } else {
            for (Attempt attempt : recentAttempts) {
                Question question = attempt.getQuestion();
                builder.append("- ").append(attempt.isCorrect() ? "CORRECT" : "WRONG")
                        .append(" | Topic: ").append(question == null ? "?" : question.getTopic())
                        .append(" | Subtopic: ")
                        .append(question == null ? "?" : question.getSubtopic())
                        .append(" | Student answer: ").append(attempt.getSubmittedAnswer())
                        .append(" | Confidence: ").append(attempt.getConfidence()).append("/5")
                        .append(" | Time: ").append(attempt.getTimeTakenSeconds()).append("s\n");
                if (attempt.getReasoning() != null && !attempt.getReasoning().isBlank()) {
                    builder.append("  Student reasoning: ")
                            .append(attempt.getReasoning().strip()).append("\n");
                }
            }
        }

        builder.append("""

                TASK:
                Create a similar question on the SAME topic/subtopic, adapted to this student's mistakes.
                - If the student is weak in calculation/arithmetic, keep the same concept but use fresh numbers that require careful calculation, and include the common calculation-slip result as a distractor.
                - If the student is weak in concept, probe the same concept from a slightly different angle and include distractors that reflect the confirmed misconceptions.
                - Keep the difficulty similar to the base question unless the student's confidence is low, in which case scaffold with cleaner numbers while still testing the weak area.
                - Do not copy the base question prompt; write a new question.
                - Use plain text math (for example 1/4 + 1/5, 9/20, sqrt(x), x^2) instead of LaTeX so the question and options display cleanly in a simple UI.
                - Exactly 4 distinct options, exactly one correct option.
                - Give a clear explanation and a short rationale describing how this variant targets the student's mistake.

                Return JSON with exactly these fields:
                {
                  "prompt": "question text",
                  "options": ["option A", "option B", "option C", "option D"],
                  "correctOptionIndex": 0,
                  "explanation": "worked explanation",
                  "difficulty": "EASY | MEDIUM | HARD",
                  "misconceptionKey": "one valid misconception key if applicable",
                  "rationale": "how this question adapts to the student's mistakes"
                }
                """);
        return builder.toString();
    }

    private AiQuestionDraft parseDraft(
            String rawResponse,
            String baseDifficulty,
            Long baseQuestionId
    ) {
        if (rawResponse == null || rawResponse.isBlank()) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "AI returned an empty question. Try again.");
        }
        String json = rawResponse.strip();
        int start = json.indexOf('{');
        int end = json.lastIndexOf('}');
        if (start < 0 || end <= start) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "AI returned an invalid question. Try again.");
        }
        json = json.substring(start, end + 1);
        try {
            JsonNode node = objectMapper.readTree(json);
            String prompt = text(node, "prompt");
            if (prompt == null || prompt.isBlank()) {
                throw new IllegalArgumentException("prompt is required");
            }
            JsonNode optionsNode = node.get("options");
            if (optionsNode == null || !optionsNode.isArray() || optionsNode.size() != 4) {
                throw new IllegalArgumentException("options must contain exactly 4 items");
            }
            List<String> options = new ArrayList<>();
            Set<String> unique = new HashSet<>();
            for (JsonNode optionNode : optionsNode) {
                String option = optionNode.isTextual() ? optionNode.asText().strip() : "";
                if (option.isEmpty()) {
                    throw new IllegalArgumentException("options cannot be blank");
                }
                if (option.length() > 1000) {
                    throw new IllegalArgumentException("option is too long");
                }
                if (!unique.add(option.toUpperCase(Locale.ROOT))) {
                    throw new IllegalArgumentException("options must be distinct");
                }
                options.add(option);
            }
            int correctIndex = parseCorrectIndex(node.get("correctOptionIndex"));
            String explanation = text(node, "explanation");
            if (explanation == null || explanation.isBlank()) {
                throw new IllegalArgumentException("explanation is required");
            }
            String difficulty = normalizeDifficulty(text(node, "difficulty"), baseDifficulty);
            String misconceptionKey = text(node, "misconceptionKey");
            String rationale = text(node, "rationale");
            if (rationale == null || rationale.isBlank()) {
                rationale = "Adapted from question #" + baseQuestionId
                        + " to target this student's demonstrated mistakes.";
            }
            return new AiQuestionDraft(
                    prompt.strip(),
                    options,
                    correctIndex,
                    explanation.strip(),
                    difficulty,
                    misconceptionKey,
                    rationale.strip()
            );
        } catch (ApiException exception) {
            throw exception;
        } catch (Exception exception) {
            logger.warn("AI returned unparseable question JSON ({})", exception.getClass().getSimpleName());
            throw new ApiException(
                    HttpStatus.BAD_GATEWAY,
                    "AI returned an invalid question. Try again."
            );
        }
    }

    private String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value != null && value.isTextual() ? value.asText().strip() : null;
    }

    private int parseCorrectIndex(JsonNode value) {
        if (value == null || value.isNull()) {
            throw new IllegalArgumentException("correctOptionIndex is required");
        }
        if (value.isIntegralNumber()) {
            int index = value.asInt();
            if (index >= 0 && index <= 3) {
                return index;
            }
        }
        if (value.isTextual()) {
            String raw = value.asText().strip().toUpperCase(Locale.ROOT);
            if (raw.length() == 1) {
                char letter = raw.charAt(0);
                if (letter >= 'A' && letter <= 'D') {
                    return letter - 'A';
                }
                if (letter >= '0' && letter <= '3') {
                    return letter - '0';
                }
            }
        }
        throw new IllegalArgumentException("correctOptionIndex must be 0-3 or A-D");
    }

    private String normalizeDifficulty(String value, String fallback) {
        if (value != null) {
            String upper = value.strip().toUpperCase(Locale.ROOT);
            if (upper.equals("EASY") || upper.equals("MEDIUM") || upper.equals("HARD")) {
                return upper;
            }
        }
        return fallback == null ? "EASY" : fallback.toUpperCase(Locale.ROOT);
    }

    private String resolveMisconceptionKey(String candidate, String fallback) {
        if (candidate != null) {
            String trimmed = candidate.strip();
            if (!trimmed.isEmpty() && catalogRepository.findById(trimmed).isPresent()) {
                return trimmed;
            }
        }
        return fallback == null || fallback.isBlank()
                ? TeacherQuestionService.DEFAULT_MISCONCEPTION_KEY
                : fallback;
    }

    private record VariantContext(
            Long courseId,
            Long questionId,
            Long studentId,
            String baseDifficulty,
            String baseMisconceptionKey,
            String userPrompt
    ) {
    }

    private record AiQuestionDraft(
            String prompt,
            List<String> options,
            int correctOptionIndex,
            String explanation,
            String difficulty,
            String misconceptionKey,
            String rationale
    ) {
    }

    public record QuestionEnrichment(
            String explanation,
            String misconceptionKey
    ) {
    }
}
