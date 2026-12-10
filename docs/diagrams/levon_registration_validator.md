# Levon Trachsel: registration validator (Mermaid)

```mermaid
classDiagram
    class RegistrationValidator {
        +missingFields(form)
        +isValidEmail(email)
        +isStrongPassword(password)
        +isValidPhone(phone)
        +isValidLinkedIn(url)
        +buildPayload(form)
        +validate(form)
    }
    class RegistrationPage {
        <<React page, registration.jsx>>
    }
    RegistrationPage --> RegistrationValidator : validate(form)
    RegistrationValidator ..> RegistrationValidator : validate uses the is... checks
```
