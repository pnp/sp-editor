/**
 * Help for calculated column formulas: the functions SharePoint supports and samples
 * that are filled in with the site's own columns.
 */
import type { CalculatedResult } from './create'
import type { ISiteColumn } from './model'

export interface IFormulaFunction {
  name: string
  category: 'Logic' | 'Text' | 'Date' | 'Math'
  syntax: string
  description: string
  example: string
}

export const FORMULA_FUNCTIONS: IFormulaFunction[] = [
  // Logic
  { name: 'IF', category: 'Logic', syntax: 'IF(test, value_if_true, value_if_false)', description: 'One value if the test is true, another if not.', example: '=IF([Amount]>1000,"Large","Small")' },
  { name: 'AND', category: 'Logic', syntax: 'AND(test1, test2, …)', description: 'True if all tests are true.', example: '=AND([Approved],[Amount]<500)' },
  { name: 'OR', category: 'Logic', syntax: 'OR(test1, test2, …)', description: 'True if any test is true.', example: '=OR([Status]="Done",[Status]="Closed")' },
  { name: 'NOT', category: 'Logic', syntax: 'NOT(test)', description: 'Reverses true and false.', example: '=NOT([Approved])' },
  { name: 'ISBLANK', category: 'Logic', syntax: 'ISBLANK(value)', description: 'True if the value is empty.', example: '=IF(ISBLANK([Owner]),"Unassigned","Assigned")' },
  { name: 'ISERROR', category: 'Logic', syntax: 'ISERROR(value)', description: 'True if the value is an error, e.g. division by zero.', example: '=IF(ISERROR([A]/[B]),0,[A]/[B])' },
  { name: 'ISNUMBER', category: 'Logic', syntax: 'ISNUMBER(value)', description: 'True if the value is a number.', example: '=ISNUMBER(VALUE([Code]))' },
  { name: 'ISTEXT', category: 'Logic', syntax: 'ISTEXT(value)', description: 'True if the value is text.', example: '=ISTEXT([Code])' },
  { name: 'CHOOSE', category: 'Logic', syntax: 'CHOOSE(index, value1, value2, …)', description: 'Picks a value by its position (1, 2, 3…).', example: '=CHOOSE(WEEKDAY([Date]),"Sun","Mon","Tue","Wed","Thu","Fri","Sat")' },
  // Text
  { name: 'CONCATENATE', category: 'Text', syntax: 'CONCATENATE(text1, text2, …)', description: 'Joins texts. The & operator does the same.', example: '=CONCATENATE([First name]," ",[Last name])' },
  { name: 'LEFT', category: 'Text', syntax: 'LEFT(text, count)', description: 'The first characters of a text.', example: '=LEFT([Title],3)' },
  { name: 'RIGHT', category: 'Text', syntax: 'RIGHT(text, count)', description: 'The last characters of a text.', example: '=RIGHT([Code],4)' },
  { name: 'MID', category: 'Text', syntax: 'MID(text, start, count)', description: 'Characters from the middle of a text, starting at position start.', example: '=MID([Code],3,2)' },
  { name: 'LEN', category: 'Text', syntax: 'LEN(text)', description: 'The number of characters.', example: '=LEN([Title])' },
  { name: 'FIND', category: 'Text', syntax: 'FIND(find_text, text, [start])', description: 'Position of a text inside another, case-sensitive.', example: '=FIND("-",[Code])' },
  { name: 'SEARCH', category: 'Text', syntax: 'SEARCH(find_text, text, [start])', description: 'Like FIND, but not case-sensitive.', example: '=SEARCH("urgent",[Title])' },
  { name: 'SUBSTITUTE', category: 'Text', syntax: 'SUBSTITUTE(text, old_text, new_text, [instance])', description: 'Replaces a text with another.', example: '=SUBSTITUTE([Code],"-","")' },
  { name: 'REPLACE', category: 'Text', syntax: 'REPLACE(text, start, count, new_text)', description: 'Replaces characters at a position.', example: '=REPLACE([Code],1,2,"XX")' },
  { name: 'UPPER', category: 'Text', syntax: 'UPPER(text)', description: 'Upper case.', example: '=UPPER([Code])' },
  { name: 'LOWER', category: 'Text', syntax: 'LOWER(text)', description: 'Lower case.', example: '=LOWER([Email])' },
  { name: 'PROPER', category: 'Text', syntax: 'PROPER(text)', description: 'Capitalizes each word.', example: '=PROPER([Name])' },
  { name: 'TRIM', category: 'Text', syntax: 'TRIM(text)', description: 'Removes extra spaces.', example: '=TRIM([Title])' },
  { name: 'REPT', category: 'Text', syntax: 'REPT(text, count)', description: 'Repeats a text, e.g. for a simple bar.', example: '=REPT("★",[Rating])' },
  { name: 'TEXT', category: 'Text', syntax: 'TEXT(value, format)', description: 'Formats a number or date as text.', example: '=TEXT([Date],"yyyy-mm-dd")' },
  { name: 'VALUE', category: 'Text', syntax: 'VALUE(text)', description: 'Turns a text into a number.', example: '=VALUE(LEFT([Code],3))' },
  { name: 'FIXED', category: 'Text', syntax: 'FIXED(number, [decimals], [no_commas])', description: 'A number as text with fixed decimals.', example: '=FIXED([Price],2)' },
  { name: 'EXACT', category: 'Text', syntax: 'EXACT(text1, text2)', description: 'True if two texts are the same, case-sensitive.', example: '=EXACT([Code],UPPER([Code]))' },
  // Date
  { name: 'DATE', category: 'Date', syntax: 'DATE(year, month, day)', description: 'A date from its parts.', example: '=DATE(YEAR([Date]),12,31)' },
  { name: 'YEAR', category: 'Date', syntax: 'YEAR(date)', description: 'The year of a date.', example: '=YEAR([Date])' },
  { name: 'MONTH', category: 'Date', syntax: 'MONTH(date)', description: 'The month, 1–12.', example: '=MONTH([Date])' },
  { name: 'DAY', category: 'Date', syntax: 'DAY(date)', description: 'The day of the month, 1–31.', example: '=DAY([Date])' },
  { name: 'HOUR', category: 'Date', syntax: 'HOUR(datetime)', description: 'The hour, 0–23.', example: '=HOUR([Start])' },
  { name: 'MINUTE', category: 'Date', syntax: 'MINUTE(datetime)', description: 'The minute, 0–59.', example: '=MINUTE([Start])' },
  { name: 'WEEKDAY', category: 'Date', syntax: 'WEEKDAY(date, [type])', description: 'Day of the week: 1 = Sunday by default, type 2 makes 1 = Monday.', example: '=WEEKDAY([Date],2)' },
  { name: 'DATEDIF', category: 'Date', syntax: 'DATEDIF(start, end, unit)', description: 'Difference between dates in "d" days, "m" months or "y" years. Start must be before end.', example: '=DATEDIF([Start],[End],"d")' },
  { name: 'DATEVALUE', category: 'Date', syntax: 'DATEVALUE(text)', description: 'Turns a date written as text into a date.', example: '=DATEVALUE("2026-12-31")' },
  { name: 'TIME', category: 'Date', syntax: 'TIME(hour, minute, second)', description: 'A time of day, to add to a date.', example: '=[Date]+TIME(9,0,0)' },
  // Math
  { name: 'ROUND', category: 'Math', syntax: 'ROUND(number, decimals)', description: 'Rounds to the given decimals.', example: '=ROUND([Price]*1.24,2)' },
  { name: 'ROUNDUP', category: 'Math', syntax: 'ROUNDUP(number, decimals)', description: 'Rounds up, away from zero.', example: '=ROUNDUP([Hours],0)' },
  { name: 'ROUNDDOWN', category: 'Math', syntax: 'ROUNDDOWN(number, decimals)', description: 'Rounds down, towards zero.', example: '=ROUNDDOWN([Hours],0)' },
  { name: 'INT', category: 'Math', syntax: 'INT(number)', description: 'Rounds down to a whole number.', example: '=INT([Minutes]/60)' },
  { name: 'MOD', category: 'Math', syntax: 'MOD(number, divisor)', description: 'The remainder of a division.', example: '=MOD([Minutes],60)' },
  { name: 'ABS', category: 'Math', syntax: 'ABS(number)', description: 'The number without its sign.', example: '=ABS([Budget]-[Actual])' },
  { name: 'SUM', category: 'Math', syntax: 'SUM(number1, number2, …)', description: 'Adds numbers.', example: '=SUM([Q1],[Q2],[Q3],[Q4])' },
  { name: 'AVERAGE', category: 'Math', syntax: 'AVERAGE(number1, number2, …)', description: 'The average.', example: '=AVERAGE([Score1],[Score2])' },
  { name: 'MAX', category: 'Math', syntax: 'MAX(number1, number2, …)', description: 'The largest value.', example: '=MAX([Q1],[Q2])' },
  { name: 'MIN', category: 'Math', syntax: 'MIN(number1, number2, …)', description: 'The smallest value.', example: '=MIN([Q1],[Q2])' },
  { name: 'POWER', category: 'Math', syntax: 'POWER(number, power)', description: 'A number raised to a power.', example: '=POWER([Side],2)' },
  { name: 'SQRT', category: 'Math', syntax: 'SQRT(number)', description: 'The square root.', example: '=SQRT([Area])' },
  { name: 'CEILING', category: 'Math', syntax: 'CEILING(number, significance)', description: 'Rounds up to the nearest multiple.', example: '=CEILING([Price],0.05)' },
  { name: 'FLOOR', category: 'Math', syntax: 'FLOOR(number, significance)', description: 'Rounds down to the nearest multiple.', example: '=FLOOR([Price],0.05)' },
]

/** Placeholders in sample templates, by the kind of column they need. */
type Slot = 'date' | 'date2' | 'text' | 'text2' | 'number' | 'number2' | 'choice'

export interface IFormulaSample {
  key: string
  category: 'Dates' | 'Text' | 'Numbers' | 'Logic'
  title: string
  /** With {slot} placeholders, e.g. "={date}+7". */
  template: string
  resultType: CalculatedResult
  decimals?: string
  percentage?: boolean
}

export const FORMULA_SAMPLES: IFormulaSample[] = [
  { key: 'addDays', category: 'Dates', title: 'Date plus 7 days', template: '={date}+7', resultType: 'DateTime' },
  { key: 'daysBetween', category: 'Dates', title: 'Days between two dates', template: '=DATEDIF({date},{date2},"d")', resultType: 'Number', decimals: '0' },
  { key: 'endOfMonth', category: 'Dates', title: 'Last day of the month', template: '=DATE(YEAR({date}),MONTH({date})+1,1)-1', resultType: 'DateTime' },
  { key: 'yearMonth', category: 'Dates', title: 'Year and month (2026-12)', template: '=TEXT({date},"yyyy-mm")', resultType: 'Text' },
  { key: 'quarter', category: 'Dates', title: 'Quarter (Q1–Q4)', template: '="Q"&ROUNDUP(MONTH({date})/3,0)', resultType: 'Text' },
  { key: 'weekday', category: 'Dates', title: 'Weekday name', template: '=TEXT({date},"dddd")', resultType: 'Text' },
  { key: 'late', category: 'Dates', title: 'Second date is after the first (e.g. done after due)', template: '={date2}>{date}', resultType: 'Boolean' },
  { key: 'join', category: 'Text', title: 'Join two columns', template: '={text}&" "&{text2}', resultType: 'Text' },
  { key: 'left', category: 'Text', title: 'First three characters', template: '=LEFT({text},3)', resultType: 'Text' },
  { key: 'upper', category: 'Text', title: 'Upper case', template: '=UPPER({text})', resultType: 'Text' },
  { key: 'length', category: 'Text', title: 'Number of characters', template: '=LEN({text})', resultType: 'Number', decimals: '0' },
  { key: 'missing', category: 'Text', title: 'Missing value check', template: '=IF(ISBLANK({text}),"Missing","OK")', resultType: 'Text' },
  { key: 'vat', category: 'Numbers', title: 'Add 24% VAT', template: '={number}*1.24', resultType: 'Currency', decimals: '2' },
  { key: 'round', category: 'Numbers', title: 'Round to 2 decimals', template: '=ROUND({number},2)', resultType: 'Number', decimals: '2' },
  { key: 'sum', category: 'Numbers', title: 'Sum of two columns', template: '={number}+{number2}', resultType: 'Number' },
  { key: 'percent', category: 'Numbers', title: 'Share of another column (%)', template: '=IF({number2}=0,0,{number}/{number2})', resultType: 'Number', percentage: true },
  { key: 'size', category: 'Logic', title: 'Size category (Large / Medium / Small)', template: '=IF({number}>1000,"Large",IF({number}>100,"Medium","Small"))', resultType: 'Text' },
  { key: 'choiceScore', category: 'Logic', title: 'Choice to a number (High = 3…)', template: '=IF({choice}="High",3,IF({choice}="Medium",2,1))', resultType: 'Number', decimals: '0' },
  { key: 'bothFilled', category: 'Logic', title: 'Both columns filled in', template: '=AND(NOT(ISBLANK({text})),NOT(ISBLANK({text2})))', resultType: 'Boolean' },
]

const SLOT_TYPES: Record<'date' | 'text' | 'number' | 'choice', string[]> = {
  date: ['DateTime'],
  text: ['Text'],
  number: ['Number', 'Currency', 'Integer'],
  choice: ['Choice'],
}

const PLACEHOLDER: Record<Slot, string> = {
  date: '[Date column]',
  date2: '[Second date column]',
  text: '[Text column]',
  text2: '[Second text column]',
  number: '[Number column]',
  number2: '[Second number column]',
  choice: '[Choice column]',
}

/**
 * The sample's formula with the site's columns in it: custom columns first, then visible
 * built-in ones (e.g. Created, Title). A slot with no matching column keeps a placeholder.
 */
export function fillSample(sample: IFormulaSample, fields: ISiteColumn[]): string {
  const visible = fields.filter((f) => !f.hidden)
  const ranked = [...visible.filter((f) => !f.builtIn), ...visible.filter((f) => f.builtIn)]
  const used = new Set<string>()
  return sample.template.replace(/\{(\w+)\}/g, (_, slot: Slot) => {
    const base = slot.replace(/2$/, '') as keyof typeof SLOT_TYPES
    const column = ranked.find((f) => SLOT_TYPES[base].includes(f.type) && !used.has(f.id))
    if (!column) return PLACEHOLDER[slot]
    used.add(column.id)
    return `[${column.title}]`
  })
}

/**
 * Formulas written for a site in a semicolon locale (e.g. Finnish) use ";" between arguments
 * and "," in decimals. SharePoint stores them with "," and ".", so convert outside quotes and [ ].
 */
export function normalizeSeparators(formula: string): string {
  const parts = formula.split(/("[^"]*"|\[[^\]]*\])/)
  const usesSemicolons = parts.some((p, i) => i % 2 === 0 && p.includes(';'))
  if (!usesSemicolons) return formula
  return parts
    .map((p, i) => (i % 2 === 1 ? p : p.replace(/(\d),(\d)/g, '$1.$2').replace(/;/g, ',')))
    .join('')
}
