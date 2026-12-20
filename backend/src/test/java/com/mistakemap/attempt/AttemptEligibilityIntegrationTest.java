package com.mistakemap.attempt;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.reset;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.mistakemap.catalog.Question;
import com.mistakemap.catalog.QuestionRepository;
import com.mistakemap.catalog.QuestionVisibility;
import com.mistakemap.geniffy.GeniffyClient;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers(disabledWithoutDocker = true)
@SpringBootTest(properties = "geniffy.sync.scheduler-enabled=false")
@AutoConfigureMockMvc
@Transactional
class AttemptEligibilityIntegrationTest {

    private static final String EXAM = "ELIGIBILITY_EXAM";

    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16-alpine")
            .withDatabaseName("mistakemap")
            .withUsername("mistakemap")
            .withPassword("mistakemap");

    @DynamicPropertySource
    static void datasourceProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private QuestionRepository questionRepository;

    @MockitoBean
    private GeniffyClient geniffyClient;

    @BeforeEach
    void resetGeniffyClient() {
        reset(geniffyClient);
    }

    @Test
    void enforcesCourseAndTargetEligibilityAndQuarantinesLegacyGlobalQuestions()
            throws Exception {
        MockHttpSession teacher = login("demo_teacher");
        MockHttpSession student = login("demo_student_1");
        MockHttpSession otherStudent = login("demo_student_2");
        long studentId = userId("demo_student_1");
        long otherStudentId = userId("demo_student_2");

        long courseA = createCourse(teacher, "Course A");
        long courseB = createCourse(teacher, "Course B");
        assignCourse(student, courseA);
        assignCourse(otherStudent, courseA);

        long courseAQuestionId = saveQuestion(
                courseA,
                null,
                "Eligible course A question"
        );
        long courseBQuestionId = saveQuestion(
                courseB,
                null,
                "Question from another course"
        );
        long targetedQuestionId = saveQuestion(
                courseA,
                otherStudentId,
                "Question targeted at another student"
        );
        long legacyQuestionId = saveQuestion(
                null,
                null,
                "Legacy unscoped question"
        );

        List<Long> adaptiveIds = jsonLongs(
                mockMvc.perform(get("/api/v1/questions/adaptive")
                                .param("limit", "50")
                                .session(student))
                        .andExpect(status().isOk())
                        .andReturn(),
                "$[*].id"
        );
        assertThat(adaptiveIds)
                .contains(courseAQuestionId)
                .doesNotContain(courseBQuestionId, targetedQuestionId, legacyQuestionId);

        List<Long> listedIds = jsonLongs(
                mockMvc.perform(get("/api/v1/questions")
                                .param("exam", EXAM)
                                .param("limit", "50")
                                .session(student))
                        .andExpect(status().isOk())
                        .andReturn(),
                "$[*].id"
        );
        assertThat(listedIds)
                .contains(courseAQuestionId)
                .doesNotContain(courseBQuestionId, targetedQuestionId, legacyQuestionId);

        mockMvc.perform(post("/api/v1/attempts")
                        .session(student)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(attemptPayload(courseBQuestionId)))
                .andExpect(status().isNotFound());

        mockMvc.perform(post("/api/v1/attempts")
                        .session(student)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(attemptPayload(targetedQuestionId)))
                .andExpect(status().isNotFound());

        mockMvc.perform(post("/api/v1/attempts")
                        .session(student)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(attemptPayload(courseAQuestionId)))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/v1/attempts")
                        .session(student)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(attemptPayload(legacyQuestionId)))
                .andExpect(status().isNotFound());

        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM attempt WHERE student_id = ?",
                Long.class,
                studentId
        )).isEqualTo(1);
    }

    @Test
    void unassignedStudentCanAnswerPublicCatalogButNotLegacyGlobalQuestion() throws Exception {
        long legacyQuestionId = saveQuestion(null, null, "Legacy question for unassigned student");
        long publicQuestionId = questionRepository.findByExternalKey(
                "fractions-denominator-addition"
        ).orElseThrow().getId();
        MockHttpSession student = login("demo_student_1");

        mockMvc.perform(post("/api/v1/attempts")
                        .session(student)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(attemptPayload(legacyQuestionId)))
                .andExpect(status().isNotFound());

        mockMvc.perform(post("/api/v1/attempts")
                        .session(student)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(attemptPayload(publicQuestionId)))
                .andExpect(status().isCreated());
    }

    private long saveQuestion(Long courseId, Long targetStudentId, String prompt) {
        Long teacherId = jdbcTemplate.queryForObject(
                "SELECT id FROM app_user WHERE username = 'demo_teacher'",
                Long.class
        );
        Question question = new Question(
                "eligibility-" + UUID.randomUUID(),
                EXAM,
                "Fractions",
                "Addition",
                "EASY",
                prompt,
                "EXACT",
                "5/6",
                "Use a common denominator of 6.",
                "arithmetic.denominator_addition",
                true,
                QuestionVisibility.RESTRICTED,
                teacherId,
                courseId,
                null,
                null,
                null,
                null,
                null,
                targetStudentId,
                false,
                false,
                null
        );
        return questionRepository.saveAndFlush(question).getId();
    }

    private long createCourse(MockHttpSession teacher, String name) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/teacher/courses")
                        .session(teacher)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "%s",
                                  "exam": "%s"
                                }
                                """.formatted(name, EXAM)))
                .andExpect(status().isCreated())
                .andReturn();
        return jsonLong(result, "$.id");
    }

    private void assignCourse(MockHttpSession student, long courseId) throws Exception {
        mockMvc.perform(put("/api/v1/students/me/course")
                        .session(student)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"courseId": %d}
                                """.formatted(courseId)))
                .andExpect(status().isOk());
    }

    private String attemptPayload(long questionId) {
        return """
                {
                  "questionId": %d,
                  "answer": "5/6",
                  "reasoning": "I used a common denominator.",
                  "confidence": 4,
                  "timeTakenSeconds": 12
                }
                """.formatted(questionId);
    }

    private MockHttpSession login(String username) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/auth/demo-login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username": "%s"}
                                """.formatted(username)))
                .andExpect(status().isOk())
                .andReturn();
        return (MockHttpSession) result.getRequest().getSession(false);
    }

    private long userId(String username) {
        Long id = jdbcTemplate.queryForObject(
                "SELECT id FROM app_user WHERE username = ?",
                Long.class,
                username
        );
        if (id == null) {
            throw new IllegalStateException("Missing app user " + username);
        }
        return id;
    }

    private long jsonLong(MvcResult result, String path) throws Exception {
        return ((Number) JsonPath.read(
                result.getResponse().getContentAsString(),
                path
        )).longValue();
    }

    private List<Long> jsonLongs(MvcResult result, String path) throws Exception {
        List<Number> values = JsonPath.read(
                result.getResponse().getContentAsString(),
                path
        );
        return values.stream().map(Number::longValue).toList();
    }
}
