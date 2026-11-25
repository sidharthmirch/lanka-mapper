import { describe, expect, it } from 'vitest'
import { normalizePresentationText } from './presentationText'

describe('normalizePresentationText', () => {
  it.each([
    ['Exports to Germeny', 'Exports to Germany'],
    ['Grevious Hurt', 'Grievous Hurt'],
    ['Unnatural Offence/Grve Sexual Abuse', 'Unnatural Offence/Grave Sexual Abuse'],
    // Whole words only: an already-correct word containing a rule's letters is untouched.
    ['Northern Province', 'Northern Province'],
  ])('%j → %j', (raw, expected) => {
    expect(normalizePresentationText(raw)).toBe(expected)
  })
})
