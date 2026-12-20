package com.mistakemap.catalog;

import java.util.List;

public record TeacherQuestionResponse(
        Long id,
        String externalKey,
        String exam,
        String topic,
        String subtopic,
        String difficulty,
        String prompt,
        String answerType,
        String correctAnswer,
        String explanation,
        String primaryMisconceptionKey,
        boolean active,
        QuestionVisibility visibility,
        Long createdBy,
        Long courseId,
        List<String> options,
        Long parentQuestionId,
        Long targetStudentId,
        boolean generatedByAi,
        boolean studentOnly,
        String aiRationale
) {

    public static TeacherQuestionResponse from(Question question) {
        return new TeacherQuestionResponse(
                question.getId(),
                question.getExternalKey(),
                question.getExam(),
                question.getTopic(),
                question.getSubtopic(),
                question.getDifficulty(),
                question.getPrompt(),
                question.getAnswerType(),
                question.getCorrectAnswer(),
                question.getExplanation(),
                question.getPrimaryMisconceptionKey(),
                question.isActive(),
                question.getVisibility(),
                question.getCreatedBy(),
                question.getCourseId(),
                question.getOptions(),
                question.getParentQuestionId(),
                question.getTargetStudentId(),
                question.isGeneratedByAi(),
                question.isStudentOnly(),
                question.getAiRationale()
        );
    }
}
