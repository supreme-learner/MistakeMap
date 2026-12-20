package com.mistakemap.catalog;

import java.util.List;

public record QuestionSummary(
        Long id,
        String prompt,
        String exam,
        String topic,
        String subtopic,
        String difficulty,
        String answerType,
        List<String> options,
        boolean generatedByAi,
        boolean studentOnly
) {

    public static QuestionSummary from(Question question) {
        return new QuestionSummary(
                question.getId(),
                question.getPrompt(),
                question.getExam(),
                question.getTopic(),
                question.getSubtopic(),
                question.getDifficulty(),
                question.getAnswerType(),
                question.getOptions(),
                question.isGeneratedByAi(),
                question.isStudentOnly()
        );
    }
}
