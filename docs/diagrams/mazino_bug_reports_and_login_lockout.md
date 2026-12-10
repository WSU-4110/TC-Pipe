# Mazino Amuwha: bug reports and login lockout (Mermaid)

```mermaid
classDiagram
    class BugReporter {
        <<module, frontend/pages/scripts/bugReporter.js>>
        +MAX_BREADCRUMBS : 15
        +ATTEMPTS : 3
        +addBreadcrumb(what)
        +buildReport(error, extra)
        +submitUserReport(form)
        +reportError(error, extra)
        +initBugReporter()
    }
    class ErrorBoundary {
        <<React component>>
        +componentDidCatch(error)
    }
    class HelpPage {
        <<React page, help.jsx>>
        +validate()
        +sendReport()
    }
    class BugReports {
        <<factory, Backend/bugReports.js>>
        +router : POST / and GET /
        +record(report)
        +serverErrorMiddleware()
        +errorHandler()
        +scrub(text)
        +fingerprint(report)
        +newReportID()
    }
    class Mailer {
        <<createMailer>>
        +send(to, subject, text)
    }
    class LoginGuard {
        <<factory, Backend/loginGuard.js>>
        +check(username, ip)
        +recordFailure(username, ip)
        +recordSuccess(username)
        +MAX_USER_FAILURES : 5
        +LOCK_MINUTES : 60
    }
    HelpPage --> BugReporter : submitUserReport
    ErrorBoundary --> BugReporter : reportError
    BugReporter --> BugReports : POST /bug-reports
    BugReports --> Mailer : emails the team
    class LoginRoute {
        <<POST /login in Backend/index.js>>
    }
    LoginRoute --> LoginGuard : check, recordFailure, recordSuccess
    LoginRoute ..> BugReports : record() when an account locks
```
