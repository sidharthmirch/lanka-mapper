import { describe, it, expect } from 'vitest'
import { prettifyDatasetName, cleanDatasetName } from './datasetNaming'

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
  ])('%j → %j', (raw, expected) => {
    expect(cleanDatasetName(raw)).toBe(expected)
  })
})
