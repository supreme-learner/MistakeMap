-- Explicit question visibility model.
--
-- PUBLIC_CATALOG: curated catalog question available to every student.
-- RESTRICTED: teacher-created or AI-generated question; students may only
-- access it through a matching course (and matching target student when set).
-- Legacy teacher-created questions without a course remain RESTRICTED and are
-- quarantined from student access until a teacher assigns them to an owned course.
ALTER TABLE question
    ADD COLUMN visibility VARCHAR(20);

UPDATE question
SET visibility = 'PUBLIC_CATALOG'
WHERE external_key IN (
    'fractions-denominator-addition',
    'fractions-targeted-common-denominator',
    'algebra-implication-square',
    'combinatorics-committee-of-three',
    'probability-two-dice-sum-seven',
    'logic-syllogism-quantifiers',
    'geometry-isosceles-angles',
    'combinatorics-inclusion-exclusion-1-to-30'
)
  AND created_by IS NULL
  AND course_id IS NULL
  AND target_student_id IS NULL
  AND parent_question_id IS NULL
  AND generated_by_ai = FALSE;

UPDATE question
SET visibility = 'RESTRICTED'
WHERE visibility IS NULL;

ALTER TABLE question
    ALTER COLUMN visibility SET NOT NULL;

ALTER TABLE question
    ADD CONSTRAINT chk_question_visibility_values
        CHECK (visibility IN ('PUBLIC_CATALOG', 'RESTRICTED'));

ALTER TABLE question
    ADD CONSTRAINT chk_question_public_catalog_shape
        CHECK (
            visibility <> 'PUBLIC_CATALOG'
            OR (
                created_by IS NULL
                AND course_id IS NULL
                AND target_student_id IS NULL
                AND parent_question_id IS NULL
                AND generated_by_ai = FALSE
            )
        );

CREATE INDEX idx_question_visibility_course
    ON question (visibility, course_id);
