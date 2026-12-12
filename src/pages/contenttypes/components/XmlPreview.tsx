import { useState } from 'react'
import { DefaultButton, Stack, Text } from '@fluentui/react'
import CodeView, { copyText } from './CodeView'

/** A titled, read-only XML preview with a Copy button. */
const XmlPreview = ({ title, note, xml, height = 220 }: { title: string; note: string; xml: string; height?: number }) => {
  const [copied, setCopied] = useState(false)
  return (
    <Stack tokens={{ childrenGap: 6 }}>
      <Stack horizontal verticalAlign="center" horizontalAlign="space-between">
        <Text variant="mediumPlus">{title}</Text>
        <DefaultButton
          iconProps={{ iconName: 'Copy' }}
          text={copied ? 'Copied' : 'Copy'}
          disabled={!xml}
          onClick={() => {
            copyText(xml)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          }}
        />
      </Stack>
      <Text variant="small" styles={{ root: { opacity: 0.8 } }}>
        {note}
      </Text>
      <CodeView value={xml} height={height} />
    </Stack>
  )
}

export default XmlPreview
