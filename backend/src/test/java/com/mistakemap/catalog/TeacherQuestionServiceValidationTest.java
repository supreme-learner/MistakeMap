package com.mistakemap.catalog;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.mistakemap.ai.AiQuestionService;
import com.mistakemap.course.Course;
import com.mistakemap.course.CourseRepository;
import com.mistakemap.course.CourseService;
import com.mistakemap.web.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class TeacherQuestionServiceValidationTest {

    private QuestionRepository questionRepository;
    private MisconceptionCatalogRepository catalogRepository;
    private AiQuestionService aiQuestionService;
    private CourseService courseService;
    private TeacherQuestionService service;

    @BeforeEach
    void setUp() {
        questionRepository = mock(QuestionRepository.class);
        catalogRepository = mock(MisconceptionCatalogRepository.class);
        CourseRepository courseRepository = mock(CourseRepository.class);
        aiQuestionService = mock(AiQuestionService.class);
        courseService = mock(CourseService.class);
        Course course = mock(Course.class);
        when(course.getId()).thenReturn(9L);
        when(course.getExam()).thenReturn("VISIBILITY_EXAM");
        when(courseService.requireOwnedCourse(any(), eq(9L))).thenReturn(course);
        service = new TeacherQuestionService(
                questionRepository,
                catalogRepository,
                courseRepository,
                aiQuestionService,
                courseService
        );
    }

    @Test
    void rejectsMissingAndBlankRequiredFieldsAtServiceLayer() {
        assertThatThrownBy(() -> service.createQuestion(
                null,
                9L,
                request(" ", "VISIBILITY_EXAM", "Fractions", "Addition", "EASY", "5/6")
        ))
                .isInstanceOf(ApiException.class)
                .hasMessage("prompt is required");

        assertThatThrownBy(() -> service.createQuestion(
                null,
                9L,
                request("Prompt", " ", "Fractions", "Addition", "EASY", "5/6")
        ))
                .isInstanceOf(ApiException.class)
                .hasMessage("exam is required");

        assertThatThrownBy(() -> service.createQuestion(
                null,
                9L,
                request("Prompt", "VISIBILITY_EXAM", "", "Addition", "EASY", "5/6")
        ))
                .isInstanceOf(ApiException.class)
                .hasMessage("topic is required");

        assertThatThrownBy(() -> service.createQuestion(
                null,
                9L,
                request("Prompt", "VISIBILITY_EXAM", "Fractions", " ", "EASY", "5/6")
        ))
                .isInstanceOf(ApiException.class)
                .hasMessage("subtopic is required");

        assertThatThrownBy(() -> service.createQuestion(
                null,
                9L,
                request("Prompt", "VISIBILITY_EXAM", "Fractions", "Addition", " ", "5/6")
        ))
                .isInstanceOf(ApiException.class)
                .hasMessage("difficulty is required");

        assertThatThrownBy(() -> service.createQuestion(
                null,
                9L,
                request("Prompt", "VISIBILITY_EXAM", "Fractions", "Addition", "EASY", " ")
        ))
                .isInstanceOf(ApiException.class)
                .hasMessage("Correct answer is required");
    }

    private CreateQuestionRequest request(
            String prompt,
            String exam,
            String topic,
            String subtopic,
            String difficulty,
            String correctAnswer
    ) {
        return new CreateQuestionRequest(
                prompt,
                exam,
                topic,
                subtopic,
                difficulty,
                "EXACT",
                correctAnswer,
                "Use a common denominator.",
                null,
                null,
                null
        );
    }
}
