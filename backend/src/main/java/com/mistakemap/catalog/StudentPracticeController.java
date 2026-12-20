package com.mistakemap.catalog;

import com.mistakemap.auth.AppUser;
import com.mistakemap.auth.DemoSessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/students/me/practice")
public class StudentPracticeController {

    private final DemoSessionService sessionService;
    private final StudentPracticeService practiceService;

    public StudentPracticeController(
            DemoSessionService sessionService,
            StudentPracticeService practiceService
    ) {
        this.sessionService = sessionService;
        this.practiceService = practiceService;
    }

    @GetMapping("/weaknesses")
    public List<StudentPracticeService.Weakness> listWeaknesses(HttpServletRequest request) {
        AppUser student = sessionService.currentStudent(request);
        return practiceService.listWeaknesses(student);
    }

    @PostMapping("/generate")
    public StudentPracticeService.GenerateResult generate(
            HttpServletRequest request,
            @RequestParam(defaultValue = "3") int count
    ) {
        AppUser student = sessionService.currentStudent(request);
        return practiceService.generatePracticeQuestions(student, count);
    }

    @PostMapping("/{questionId}/solved")
    public ResponseEntity<Void> markSolved(
            HttpServletRequest request,
            @PathVariable Long questionId
    ) {
        AppUser student = sessionService.currentStudent(request);
        practiceService.markSolved(student, questionId);
        return ResponseEntity.status(HttpStatus.NO_CONTENT).build();
    }
}
