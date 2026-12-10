# Ali Karaali: dashboard helpers (Mermaid)

dashboardHelpers.js is a module of functions, so it is drawn as one «module» box.

```mermaid
classDiagram
    class DashboardHelpers {
        <<module, frontend/pages/scripts/dashboardHelpers.js>>
        +SOON_DAYS : 7
        +WATCH_DAYS : 14
        +relative(days)
        +cmpNullLast(a, b)
        +analyze(transaction)
        +compute(transactions)
        +attentionItems(deals)
        +lastMonths(n)
        -assessRisk(t, closeDays, openCount, overdueCount)
    }
    class TransactionsPage {
        <<React page, transactions.jsx>>
    }
    TransactionsPage --> DashboardHelpers : analyze, cmpNullLast, fmtDate
```
