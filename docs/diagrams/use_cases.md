# Use case diagram (Mermaid)

```mermaid
flowchart LR
    C(["Coordinator / broker"])
    A(["Admin"])
    subgraph TCPipe["TC Pipe"]
        UC1(["Register (validated form)"])
        UC2(["Log in (locked after 5 wrong passwords)"])
        UC3(["See dashboard: closing soon, overdue, high risk"])
        UC4(["Add, edit or delete a deal"])
        UC5(["Filter and search transactions"])
        UC6(["See calendar of deadlines"])
        UC7(["Ask the chatbot"])
        UC8(["Report a bug"])
        UC9(["Receive automatic bug reports"])
    end
    C --- UC1
    C --- UC2
    C --- UC3
    C --- UC4
    C --- UC5
    C --- UC6
    C --- UC7
    C --- UC8
    A --- UC9
    A --- UC2
    UC4 -. includes .-> UC2
    UC3 -. includes .-> UC2
```
