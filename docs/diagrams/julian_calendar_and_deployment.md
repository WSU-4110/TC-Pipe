# Julian Boone: dashboard calendar and deployment (Mermaid)

```mermaid
classDiagram
    class Dashboard {
        <<React page, dashboard.jsx>>
    }
    class CalendarView {
        <<React component, CalendarView.jsx>>
        +deals
        +deadlines
        -deadlinesToEvents(deadlines, deals)
        -TYPE_COLORS
    }
    class ReactBigCalendar {
        <<library, react-big-calendar>>
    }
    class ExpressServer {
        <<Backend/index.js on Elastic Beanstalk>>
        +serves frontend/dist
        +routes: /register, /login, /assistant
    }
    Dashboard --> CalendarView : renders
    CalendarView --> ReactBigCalendar : uses
    ExpressServer ..> Dashboard : serves the built app
```
