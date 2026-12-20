package com.mistakemap.catalog;

import com.mistakemap.ai.AiClient;
import com.mistakemap.attempt.StudentMisconceptionRepository;
import com.mistakemap.auth.AppUser;
import com.mistakemap.auth.UserRole;
import com.mistakemap.geniffy.GeniffyMemoryService;
import com.mistakemap.performance.MisconceptionPerformance;
import com.mistakemap.performance.StudentPerformanceService;
import com.mistakemap.web.ApiException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
public class StudentPracticeService {

    private static final int DEFAULT_QUESTION_COUNT = 3;
    private static final int MAX_QUESTION_COUNT = 10;

    private final QuestionRepository questionRepository;
    private final MisconceptionCatalogRepository catalogRepository;
    private final AiClient aiClient;
    private final StudentMisconceptionRepository misconceptionRepository;
    private final GeniffyMemoryService geniffyMemoryService;
    private final StudentPerformanceService performanceService;

    public StudentPracticeService(
            QuestionRepository questionRepository,
            MisconceptionCatalogRepository catalogRepository,
            AiClient aiClient,
            StudentMisconceptionRepository misconceptionRepository,
            GeniffyMemoryService geniffyMemoryService,
            StudentPerformanceService performanceService
    ) {
        this.questionRepository = questionRepository;
        this.catalogRepository = catalogRepository;
        this.aiClient = aiClient;
        this.misconceptionRepository = misconceptionRepository;
        this.geniffyMemoryService = geniffyMemoryService;
        this.performanceService = performanceService;
    }

    public record Weakness(
            String key,
            String label,
            long confirmedCount,
            boolean mastered
    ) {}

    public record PracticeQuestion(
            Long id,
            String prompt,
            List<String> options,
            String primaryMisconceptionKey,
            String difficulty
    ) {}

    public record GenerateResult(
            List<Weakness> weaknesses,
            List<PracticeQuestion> questions
    ) {}

    @Transactional(readOnly = true)
    public List<Weakness> listWeaknesses(AppUser student) {
        if (student.getRole() != UserRole.STUDENT) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Student access required");
        }
        var performance = performanceService.describe(student);
        Map<String, Weakness> byKey = new LinkedHashMap<>();
        for (MisconceptionPerformance m : performance.misconceptions()) {
            boolean mastered = "MASTERED".equals(m.masteryStatus());
            byKey.merge(
                    m.misconceptionKey(),
                    new Weakness(
                            m.misconceptionKey(),
                            m.label(),
                            m.confirmedCount(),
                            mastered
                    ),
                    (existing, replacement) -> new Weakness(
                            existing.key(),
                            existing.label(),
                            existing.confirmedCount() + replacement.confirmedCount(),
                            existing.mastered() || replacement.mastered()
                    )
            );
        }
        return new ArrayList<>(byKey.values());
    }

    @Transactional
    public GenerateResult generatePracticeQuestions(AppUser student, int count) {
        if (student.getRole() != UserRole.STUDENT) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Student access required");
        }
        if (count < 1 || count > MAX_QUESTION_COUNT) {
            count = DEFAULT_QUESTION_COUNT;
        }

        List<Weakness> weaknesses = listWeaknesses(student);
        List<Weakness> unmastered = weaknesses.stream()
                .filter(w -> !w.mastered())
                .toList();
        if (unmastered.isEmpty()) {
            return new GenerateResult(weaknesses, List.of());
        }

        var briefing = geniffyMemoryService.recall(student);

        List<PracticeQuestion> questions = new ArrayList<>();
        int toGenerate = Math.min(count, unmastered.size());
        for (int i = 0; i < toGenerate; i++) {
            Weakness weakness = unmastered.get(i);
            String cue = buildCue(weakness, briefing.briefing());
            String rawResponse = aiClient.chat(
                    "You are an expert exam question writer. Create exactly one multiple-choice question " +
                            "targeting a specific student misconception. Return only valid JSON, no markdown.",
                    cue
            );
            AiQuestionDraft draft = parseDraft(rawResponse, weakness);

            var misconception = catalogRepository.findById(weakness.key())
                    .orElse(null);

            Question question = new Question(
                    "practice-" + UUID.randomUUID(),
                    "GENERAL",
                    weakness.label(),
                    weakness.key(),
                    "MEDIUM",
                    draft.prompt(),
                    "MCQ",
                    draft.correctAnswer(),
                    draft.explanation(),
                    weakness.key(),
                    true,
                    QuestionVisibility.RESTRICTED,
                    student.getId(),
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    student.getId(),
                    true,
                    true,
                    "AI-generated practice question targeting confirmed weakness: " + weakness.key()
            );
            if (misconception != null) {
                question.addTargetMisconception(misconception);
            }
            questionRepository.save(question);
            questions.add(new PracticeQuestion(
                    question.getId(),
                    question.getPrompt(),
                    question.getOptions(),
                    question.getPrimaryMisconceptionKey(),
                    question.getDifficulty()
            ));
        }
        return new GenerateResult(weaknesses, questions);
    }

    @Transactional
    public void markSolved(AppUser student, Long questionId) {
        if (student.getRole() != UserRole.STUDENT) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Student access required");
        }
        Question question = questionRepository.findById(questionId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Question not found"));
        if (!Boolean.TRUE.equals(question.isStudentOnly())
                || !student.getId().equals(question.getTargetStudentId())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "You do not own this practice question");
        }
        questionRepository.delete(question);
    }

    private String buildCue(Weakness weakness, String briefingText) {
        StringBuilder builder = new StringBuilder();
        builder.append("Create one multiple-choice question for a student whose confirmed weakness is: ")
                .append(weakness.key()).append(" (").append(weakness.label()).append(").\n");
        builder.append("Student briefing context: ").append(briefingText == null ? "none" : briefingText).append("\n");
        builder.append("Requirements:\n");
        builder.append("- Exactly 4 distinct options (A-D), exactly one correct.\n");
        builder.append("- Use plain text math, no LaTeX.\n");
        builder.append("- Include a clear worked explanation.\n");
        builder.append("- Return JSON with fields: prompt, options, correctOptionIndex (0-3), explanation, difficulty (EASY|MEDIUM|HARD).\n");
        return builder.toString();
    }

    private AiQuestionDraft parseDraft(String rawResponse, Weakness weakness) {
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
            ObjectMapper objectMapper = new ObjectMapper();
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
            for (JsonNode optionNode : optionsNode) {
                String option = optionNode.isTextual() ? optionNode.asText().strip() : "";
                if (option.isEmpty()) {
                    throw new IllegalArgumentException("options cannot be blank");
                }
                options.add(option);
            }
            int correctIndex = parseCorrectIndex(node.get("correctOptionIndex"));
            String correctAnswer = options.get(correctIndex);
            String explanation = text(node, "explanation");
            if (explanation == null || explanation.isBlank()) {
                explanation = "Review the concept and try again.";
            }
            String difficulty = normalizeDifficulty(text(node, "difficulty"));
            return new AiQuestionDraft(prompt.strip(), options, correctIndex, correctAnswer, explanation.strip(), difficulty);
        } catch (ApiException exception) {
            throw exception;
        } catch (Exception exception) {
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
            String raw = value.asText().strip().toUpperCase(java.util.Locale.ROOT);
            if (raw.length() == 1) {
                char letter = raw.charAt(0);
                if (letter >= 'A' && letter <= 'D') {
                    return letter - 'A';
                }
            }
        }
        throw new IllegalArgumentException("correctOptionIndex must be 0-3 or A-D");
    }

    private String normalizeDifficulty(String value) {
        if (value != null) {
            String upper = value.strip().toUpperCase(java.util.Locale.ROOT);
            if (upper.equals("EASY") || upper.equals("MEDIUM") || upper.equals("HARD")) {
                return upper;
            }
        }
        return "MEDIUM";
    }

    private record AiQuestionDraft(
            String prompt,
            List<String> options,
            int correctOptionIndex,
            String correctAnswer,
            String explanation,
            String difficulty
    ) {
    }
}
