# Hit Points, Healing, and Death

{{guide-lead
Hit points measure how much danger you can withstand. Keep current HP visible and tell the table when you need help.
}}

## Track three separate numbers

**Maximum hit points** are your usual upper limit. **Current hit points** change as you take damage or recover. Damage normally subtracts from current HP; healing adds to current HP but cannot exceed the maximum. A creature at full HP gains no extra benefit from excess healing.

**Temporary hit points** are a separate buffer, not healing. Damage removes them first, with remaining damage reducing current HP. Temporary HP from different sources do not add together: choose the old amount or the new amount. Healing cannot refill them, and they cannot restore consciousness at 0 HP. Unless their granting feature has a duration, they last until depleted or you finish a long rest.

{{guide-example
**A buffer:** You have 8 current HP and 3 temporary HP. Taking 5 damage removes the 3 temporary HP and 2 current HP: you now have **6 HP**. A healing effect of 7 raises you to your maximum of 10, not 13.
}}

## At 0 hit points

Normally, reaching 0 HP makes you **unconscious** unless the damage kills you outright. You fall prone, drop what you hold, and cannot take actions or reactions. Damage does not normally give you negative HP. Healing that restores even 1 HP ends this unconsciousness; you are still prone until you stand.

**Instant death:** If damage reduces you to 0 and the damage remaining equals or exceeds your HP maximum, you die. With maximum 10 and current 3, taking 13 damage leaves 10 after reaching 0: enough for instant death. Temporary maximum-HP changes can matter.

{{guide-source
Rules: PHB (2014), "Damage and Healing," pp. 196–198, and appendix A, "Unconscious." Apply death-save errata distinguishing one success/failure from becoming stable or dying.
}}


## Death saving throws

If you start your turn at 0 HP and are not stable, roll a d20. This special save is not tied to an ability. Normally add no ability or proficiency modifier; a specific feature may affect it.

{{guide-table
| Die result | Mark or resolve |
|:---:|:---|
| 2–9 | One failure |
| 10–19 | One success |
| Natural 1 | Two failures |
| Natural 20 | Regain 1 HP immediately |
}}

Three successes make you **stable**. Three failures kill you. Successes and failures need not be consecutive. Both counts reset when you regain HP or become stable.

<Include file="../../shared/diagrams/death-saves.md" />

## Damage while at 0

Taking damage at 0 HP causes one failed death save, or two if the damage is from a critical hit. Damage equal to or exceeding your HP maximum kills you outright. An unconscious creature is especially vulnerable: an attack that hits from within 5 feet is critical.

## Stabilizing and recovering

Use an action to make a **DC 10 Wisdom (Medicine)** check to stabilize a creature at 0 HP. A healer's kit can stabilize with an action and one use, without the check. Suitable magic may stabilize or heal according to its text.

A stable creature at 0 stays unconscious but makes no death saves. Taking damage ends stability and starts the process again. Without healing, a stable creature regains 1 HP after **1d4 hours**. Healing can restore HP sooner. Normal rest rules still have their own requirements.

