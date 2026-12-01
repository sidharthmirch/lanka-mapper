import { describe, expect, it } from 'vitest'
import type { MeasureSpec } from '@/types'
import { profileDataset, type DatasetProfile } from './datasetProfile'

const count = (unit: string, additive = true): MeasureSpec => ({ kind: 'count', unit, scale: 1, sourceDecimals: 0, additive })
const rs = (additive = true, unit = ''): MeasureSpec => ({ kind: 'currency', unit, currency: 'Rs', scale: additive ? 1e6 : 1, sourceDecimals: 0, additive })
const qty = (unit: string): MeasureSpec => ({ kind: 'quantity', unit, scale: 1, sourceDecimals: 1, additive: true })
const pct: MeasureSpec = { kind: 'percent', unit: '%', scale: 1, sourceDecimals: 1, additive: false }

type Case = [label: string, name: string, category: string | undefined, metric: string, measure: MeasureSpec, expected: Pick<DatasetProfile, 'statistic' | 'subject' | 'entity' | 'universes'>]

// Catalog names, categories and resolved measures as dataService builds them (trimmed).
// One rule: a dataset is classified on what it measures (statistic, subject, entity), and the
// universes it may be divided by follow from that, never from a keyword alone.
describe('profileDataset', () => {
  it.each<Case>([
    // "Expenditure" alone never decides: a council budget and a household budget are different things.
    ['a provincial council budget', 'Provincial Council Expenditure - Total', 'Provincial Council Finance', 'Value', rs(), { statistic: 'total', subject: 'government', entity: 'money', universes: ['residents'] }],
    ['an average household budget is already per household', 'Household Expenditure by District', 'Economy', 'Total', rs(false, '/month'), { statistic: 'average', subject: 'households', entity: 'money', universes: [] }],
    ['utility bills: per resident or per household', 'Electricity Sales - Revenue - Total (Industry and Housing-Electricity Sales)', 'Energy', 'Value', rs(), { statistic: 'total', subject: 'utility', entity: 'money', universes: ['residents', 'households'] }],
    ['GDP: per resident', 'Provincial GDP by Sector', 'Economy', 'Total', rs(), { statistic: 'total', subject: 'economy', entity: 'money', universes: ['residents'] }],
    ['utility accounts: households first', 'Electricity Sales - No. of Consumer Accounts - Total (Industry and Housing-Electricity Sales)', 'Energy', 'Value', count(''), { statistic: 'total', subject: 'utility', entity: 'accounts', universes: ['households', 'residents'] }],
    ['electricity sold', 'Electricity Sales - Units - Total (Industry and Housing-Electricity Sales)', 'Energy', 'Value', qty('GWh'), { statistic: 'total', subject: 'utility', entity: 'energy', universes: ['residents', 'households'] }],
    ['water sold', 'Water Consumption - Quantity of Water - Total (Industry and Housing-Water Consumption)', 'Water Supply', 'Value', qty('cubic m'), { statistic: 'total', subject: 'utility', entity: 'water', universes: ['residents', 'households'] }],
    ['the population itself: density, or persons per household', 'Population by District (Census)', 'Population', 'Value', count('persons'), { statistic: 'total', subject: 'residents', entity: 'population', universes: ['land-area', 'households'] }],
    // A "Population" category alone does not make a count the population.
    ['a labour force count under the Population category', 'Labour Force and Unemployment by District (Census 2024)', 'Population', 'Labour force', count('persons'), { statistic: 'total', subject: 'residents', entity: 'persons', universes: ['residents'] }],
    ['an age group named "Population aged …"', 'Educational Attainment of Adults by District (Census 2012 and 2024)', 'Population', 'Population aged 25 and over', count('persons'), { statistic: 'total', subject: 'residents', entity: 'persons', universes: ['residents'] }],
    ['migrants are flows of people', 'Internal Migration by District (Census 2024)', 'Population', 'Net lifetime migration', count('persons'), { statistic: 'total', subject: 'residents', entity: 'person-events', universes: ['residents'] }],
    ['a household count', 'Households by Type by District (Census 2024)', 'Population', 'Households', count('households'), { statistic: 'total', subject: 'households', entity: 'households', universes: ['land-area'] }],
    ['housing units against households', 'Occupied and Vacant Housing Units by District (Census 2012 and 2024)', 'Population', 'Occupied units', count('housing units'), { statistic: 'total', subject: 'households', entity: 'housing-units', universes: ['households', 'land-area'] }],
    ['house-breaking happens to households', 'Crime by District', 'Crime & Safety', 'H.B. & Theft', count('incidents'), { statistic: 'total', subject: 'residents', entity: 'property-crime', universes: ['households', 'residents'] }],
    ['road casualties are about people, not roads', 'Road Accident Casualties by District', 'Transport', 'Deaths', count('casualties'), { statistic: 'total', subject: 'residents', entity: 'incidents', universes: ['residents'] }],
    ['vehicles: per resident, or per household', 'Motor Vehicles by Province-Motor Cycles (Transport-Motor Vehicles)', 'Transport', 'Value', count('vehicles'), { statistic: 'total', subject: 'residents', entity: 'vehicles', universes: ['residents', 'households'] }],
    ['bank branches: access per resident, or coverage per km²', 'Banking Sector - Number of Branches (Banking Sector-All Banks)', 'Banking & Finance', 'Value', count(''), { statistic: 'total', subject: 'services', entity: 'facilities', universes: ['residents', 'land-area'] }],
    ['banks operating in a district do not sum', 'Banking Sector - Number of Banks (Banking Sector-All Banks)', 'Banking & Finance', 'Value', count('', false), { statistic: 'distinct-count', subject: 'services', entity: 'facilities', universes: [] }],
    ['road length is a land measure', 'Road Kilometerage - Total (Transport-Road Network)', 'Transport', 'Value', qty('km'), { statistic: 'total', subject: 'land', entity: 'length', universes: ['land-area'] }],
    ['a share is already comparable', 'Drinking Water Access by District (Census 2024)', 'Population', 'Within the housing unit', pct, { statistic: 'rate', subject: 'households', entity: 'other', universes: [] }],
    ['an unknown total has no universe', 'Widgets Shipped', undefined, 'Value', count(''), { statistic: 'total', subject: 'unknown', entity: 'other', universes: [] }],
  ])('%s', (_label, name, category, metric, measure, expected) => {
    const p = profileDataset(measure, { name, category }, metric)
    expect({ statistic: p.statistic, subject: p.subject, entity: p.entity, universes: p.universes }).toEqual(expected)
  })
})
