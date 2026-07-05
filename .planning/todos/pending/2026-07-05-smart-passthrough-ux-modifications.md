---
created: 2026-07-05
source: Phase 05 UAT approval (user)
---

# Smart-passthrough UX consideration modifications (next phase)

User approved Phase 5 but flagged that the smart-passthrough behavior needs more UX
consideration/modifications in a follow-up phase. Scope to define at planning time, and
fold in the 3 acknowledged harness gaps from 05-UAT.md:

1. idle-passthrough (SC1): overlay pointerEvents flaps / never settles to 'none' when idle
   (harness: click+text-selection pass through, but probe reads 'auto' and wheel is captured).
2. capture-on-tool / capture-on-selection (SC2): fail because the idle precondition is never
   established (reachedIdle=false).
3. regrab-from-idle (SC3): engine believes it is capturing, so the toggle goes to browse
   instead of re-grab (dead-end under harness conditions).

Suspected mechanism (untriaged): CAPTURE_INTENT{false} either late, swallowed by the
change-gate (lastWantsCaptureRef), or applied to a different iframe than the harness probes.
Diagnose with an instrumented copy of smart-passthrough-validate.cjs (MutationObserver on the
overlay iframe style attribute + page-context CAPTURE_INTENT message log).
