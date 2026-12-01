import { describe, it, expect } from 'vitest'
import { prettifyDatasetName, cleanDatasetName, explainAbbreviations } from './datasetNaming'

describe('prettifyDatasetName', () => {
  it.each([
    // Cluster parents and drop the redundant source tag.
    ['Agriculture-rubber (CBSL)', { displayName: 'Rubber', category: 'Agriculture' }],
    ['Agriculture-subsidiary Food Crops (CBSL)', { displayName: 'Subsidiary Food Crops', category: 'Agriculture' }],
    ['Analysis OF Revenue Collection OF Provincial Councils Excise Duties', { displayName: 'Provincial Council Revenue - Excise Duties', category: 'Provincial Council Revenue' }],
    [
      'Analysis of Revenue Collection of Provincial Councils-Stamp Duty (Revenue and Expenditure of Provincial Councils-Revenue of Provincial Councils)',
      { displayName: 'Provincial Council Revenue - Stamp Duty', category: 'Provincial Council Revenue' },
    ],
    [
      'Revenue and Expenditure of Provincial Councils-Expenditure-Capital Expenditure (Revenue and Expenditure of Provincial Councils-Expenditure of Provincial Councils)',
      { displayName: 'Provincial Council Expenditure - Capital Expenditure', category: 'Provincial Council Finance' },
    ],
    // A council budget never reads as all public (or household) spending.
    [
      'Revenue and Expenditure of Provincial Councils-Expenditures-Total (Revenue and Expenditure of Provincial Councils-Expenditure of Provincial Councils)',
      { displayName: 'Provincial Council Expenditure - Total', category: 'Provincial Council Finance' },
    ],
    ['Revenue and Expenditure of Provincial Councils-Expenditure of Provincial Councils', { displayName: 'Provincial Council Expenditure', category: 'Provincial Council Finance' }],
    // A council table named by its sub-table reads like the regional ones.
    ['Revenue of Provincial Councils', { displayName: 'Provincial Council Revenue', category: 'Provincial Council Revenue' }],
    // A publisher's name is not a banking topic.
    ['World Bank Indicators for Sri Lanka (137 Index Series)', { displayName: 'World Bank Indicators for Sri Lanka (137 Index Series)' }],
    [
      'Analysis of Revenue Collection of Provincial Councils-Total Revenue (Revenue and Expenditure of Provincial Councils-Revenue of Provincial Councils)',
      { displayName: 'Provincial Council Revenue - Total', category: 'Provincial Council Revenue' },
    ],
    // A topic keyword inside another subject does not decide it: licensed banks and electricity revenue are not taxes.
    ['Licensed Commercial Banks - Number of Branches (Banking Sector-Licensed Commercial Banks)', { displayName: 'Licensed Commercial Banks - Number of Branches (Banking Sector-Licensed Commercial Banks)', category: 'Banking & Finance' }],
    ['Electricity Sales - Revenue - Total (Industry and Housing-Electricity Sales)', { displayName: 'Electricity Sales - Revenue - Total (Industry and Housing-Electricity Sales)', category: 'Energy' }],
    ['Water Consumption - No. of Consumers - Total (Industry and Housing-Water Consumption)', { displayName: 'Water Consumption - No. of Consumers - Total (Industry and Housing-Water Consumption)', category: 'Water Supply' }],
    // Already-clean names keep their text and gain a topic.
    ['Unemployment Rate by District', { displayName: 'Unemployment Rate by District', category: 'Labour & Employment' }],
    ['Population by District (Census)', { displayName: 'Population by District (Census)', category: 'Population' }],
    ['Widget Index', { displayName: 'Widget Index' }],
    // An explicit trailing US-dollar scale moves out of the title into the unit.
    ['Inflow of workers Remittances by country US Million', { displayName: 'Inflow of Workers Remittances by Country', category: undefined, unit: 'US$ Mn' }],
  ])('%j', (raw, expected) => {
    expect(prettifyDatasetName(raw)).toEqual(expected)
  })
})

describe('cleanDatasetName', () => {
  it.each([
    ['REVENUE OF GDP BY District', 'Revenue of GDP by District'],
    // ADB headings glue footnote letters onto the last capitalised word.
    ['BALANCE OF PAYMENTSw Calendar Year', 'Balance of Payments Calendar Year'],
    ['Automated Teller Machines (ATMs)', 'Automated Teller Machines (ATMs)'],
    // Capitalised runs are shouting; a lone acronym, or a three-letter one in a run, stays.
    ['LABOR FORCEb Calendar Year', 'Labor Force Calendar Year'],
    ['MONEY AND INTEREST RATES As of End of Period', 'Money and Interest Rates As of End of Period'],
    ['SLTB Buses Operated', 'SLTB Buses Operated'],
    // A lone capital is a label, not an article.
    ['Road Kilometerage - Class A', 'Road Kilometerage - Class A'],
  ])('%j → %j', (raw, expected) => {
    expect(cleanDatasetName(raw)).toBe(expected)
  })
})

describe('a split table keeps its unit label; only a worded unit moves out of the title', () => {
  it.each([
    ['Central Government Finance - Debt Statistics, US$ Mn', 'Central Government Finance - Debt Statistics, US$ Mn'],
    ['Inflow of workers Remittances by country US Million', 'Inflow of Workers Remittances by Country'],
  ])('%j → %j', (raw, expected) => {
    expect(prettifyDatasetName(raw).displayName).toBe(expected)
  })
})

describe('explainAbbreviations', () => {
  it.each([
    ['SLBFE Registration by Country', 'SLBFE is the Sri Lanka Bureau of Foreign Employment.'],
    ['Tourist Arrivals by Country', ''],
  ])('%j → %j', (title, expected) => {
    expect(explainAbbreviations(title)).toBe(expected)
  })
})
