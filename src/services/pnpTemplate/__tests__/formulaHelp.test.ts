import { fillSample, FORMULA_FUNCTIONS, FORMULA_SAMPLES } from '../formulaHelp'
import { checkFormula } from '../create'
import { column } from '../__fixtures__/fixtures'

const fields = [
  column('33333333-0000-0000-0000-000000000001', 'Created', 'DateTime', '<Field />', 'Created'),
  column('33333333-0000-0000-0000-000000000002', 'DueDate', 'DateTime', '<Field />', 'Due date'),
  column('33333333-0000-0000-0000-000000000003', 'Amount', 'Currency', '<Field />', 'Amount'),
].map((f, i) => ({ ...f, builtIn: i === 0 }))

const sample = (key: string) => FORMULA_SAMPLES.find((s) => s.key === key)!

describe('formula help', () => {
  it('fills samples with custom columns first, then built-in ones', () => {
    expect(fillSample(sample('daysBetween'), fields)).toBe('=DATEDIF([Due date],[Created],"d")')
    expect(fillSample(sample('addDays'), fields)).toBe('=[Due date]+7')
  })

  it('keeps a placeholder when no column fits', () => {
    expect(fillSample(sample('sum'), fields)).toBe('=[Amount]+[Second number column]')
    expect(checkFormula(fillSample(sample('sum'), fields), fields).error).toBe('No column called [Second number column].')
  })

  it('has every sample and function filled and unique', () => {
    expect(new Set(FORMULA_SAMPLES.map((s) => s.key)).size).toBe(FORMULA_SAMPLES.length)
    expect(new Set(FORMULA_FUNCTIONS.map((f) => f.name)).size).toBe(FORMULA_FUNCTIONS.length)
    for (const f of FORMULA_FUNCTIONS) expect(f.syntax.startsWith(f.name + '(')).toBe(true)
  })
})
