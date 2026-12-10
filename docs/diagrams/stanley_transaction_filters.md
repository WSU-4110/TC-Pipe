# Stanley Chacko: transaction filters, Strategy pattern (Mermaid)

```mermaid
classDiagram
    class TransactionFilter {
        -strategies
        +constructor(strategies)
        +applyFilters(deals, filters)
    }
    class FilterStrategy {
        <<interface, implicit: each class has filter>>
        +filter(deals, value)
    }
    class SearchFilterStrategy { +filter(deals, searchQuery) }
    class StageFilterStrategy { +filter(deals, stageFilter) }
    class RiskFilterStrategy { +filter(deals, riskFilter) }
    TransactionFilter --> FilterStrategy : uses
    FilterStrategy <|.. SearchFilterStrategy
    FilterStrategy <|.. StageFilterStrategy
    FilterStrategy <|.. RiskFilterStrategy
```
