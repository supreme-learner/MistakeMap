ALTER TABLE question
    ADD COLUMN student_only BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX idx_question_student_only
    ON question (student_only);
