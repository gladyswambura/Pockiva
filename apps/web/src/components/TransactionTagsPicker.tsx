import {
  SPENDING_MOODS,
  SPENDING_TRIGGERS,
  type SpendingMood,
  type SpendingTrigger,
} from '@/lib/transactionNotes'

export function TransactionTagsPicker({
  mood,
  trigger,
  onMoodChange,
  onTriggerChange,
}: {
  mood: SpendingMood | ''
  trigger: SpendingTrigger | ''
  onMoodChange: (value: SpendingMood | '') => void
  onTriggerChange: (value: SpendingTrigger | '') => void
}) {
  return (
    <div className="transaction-tags">
      <fieldset className="transaction-tags__group">
        <legend>How did this spend feel? (optional)</legend>
        <div className="transaction-tags__options">
          {SPENDING_MOODS.map(option => (
            <button
              key={option.value}
              type="button"
              className={`transaction-tags__option${mood === option.value ? ' is-selected' : ''}`}
              aria-pressed={mood === option.value}
              onClick={() => onMoodChange(mood === option.value ? '' : option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="transaction-tags__group">
        <legend>What prompted it? (optional)</legend>
        <div className="transaction-tags__options">
          {SPENDING_TRIGGERS.map(option => (
            <button
              key={option.value}
              type="button"
              className={`transaction-tags__option${trigger === option.value ? ' is-selected' : ''}`}
              aria-pressed={trigger === option.value}
              onClick={() => onTriggerChange(trigger === option.value ? '' : option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="transaction-tags__privacy">These details are encrypted on this device.</p>
    </div>
  )
}
