import { prettyXml } from '../fieldSchema'

describe('prettyXml', () => {
  it('indents element-only content', () => {
    expect(prettyXml('<Field ID="{1}" Name="A"><CHOICES><CHOICE>x</CHOICE><CHOICE>y</CHOICE></CHOICES><Default /></Field>')).toBe(
      ['<Field ID="{1}" Name="A">', '  <CHOICES>', '    <CHOICE>x</CHOICE>', '    <CHOICE>y</CHOICE>', '  </CHOICES>', '  <Default />', '</Field>'].join('\n')
    )
  })

  it('keeps text content and escapes attributes', () => {
    expect(prettyXml('<Field Formula="a&lt;b &amp; &quot;c&quot;"><Formula>=IF([A]&lt;1, " x ", "")</Formula></Field>')).toBe(
      ['<Field Formula="a&lt;b &amp; &quot;c&quot;">', '  <Formula>=IF([A]&lt;1, " x ", "")</Formula>', '</Field>'].join('\n')
    )
  })

  it('returns non-XML unchanged', () => {
    expect(prettyXml('not xml <')).toBe('not xml <')
  })
})
