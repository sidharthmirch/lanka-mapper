import { describe, expect, it } from 'vitest'
import { hoverReducer, isHovered, NO_HOVER, type HoverAction, type HoverState } from './hover'

describe('shared hover: enter replaces, leave clears only its own hover (D66, D69)', () => {
  const onMap: HoverState = { region: 'Colombo', source: 'map' }
  it.each<[string, HoverState, HoverAction, HoverState]>([
    ['enter from nothing', NO_HOVER, { type: 'enter', region: 'Colombo', source: 'map' }, onMap],
    ['enter another region replaces', onMap, { type: 'enter', region: 'Kandy', source: 'map' }, { region: 'Kandy', source: 'map' }],
    ['leave of the hovered region clears', onMap, { type: 'leave', region: 'colombo', source: 'map' }, NO_HOVER],
    ['a late leave of the previous region keeps the new one', { region: 'Kandy', source: 'map' }, { type: 'leave', region: 'Colombo', source: 'map' }, { region: 'Kandy', source: 'map' }],
    ['another view leaving does not clear the map hover', onMap, { type: 'leave', region: 'Colombo', source: 'table' }, onMap],
    ['clear always empties', { region: 'Kandy', source: 'plot' }, { type: 'clear' }, NO_HOVER],
  ])('%s', (_label, state, action, expected) => {
    expect(hoverReducer(state, action)).toEqual(expected)
  })

  it.each<[string, HoverState, string | null, boolean]>([
    ['case-insensitive match', onMap, 'COLOMBO', true],
    ['other region', onMap, 'Kandy', false],
    ['nothing hovered', NO_HOVER, 'Colombo', false],
  ])('isHovered: %s', (_label, state, region, expected) => {
    expect(isHovered(state, region)).toBe(expected)
  })
})
