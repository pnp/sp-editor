import { MessageBar, MessageBarType } from '@fluentui/react'
import type { ISiteSchema } from '../../../services/pnpTemplate/model'

const trim = (url: string) => url.replace(/\/+$/, '').toLowerCase()

export const isSubsite = (schema: ISiteSchema) => !!schema.siteUrl && trim(schema.siteUrl) !== trim(schema.webUrl)

/** Shown when creating on a subsite: the item is only available there and below. */
const SubsiteWarning = ({ schema, what }: { schema: ISiteSchema; what: string }) =>
  isSubsite(schema) ? (
    <MessageBar messageBarType={MessageBarType.warning} isMultiline>
      This is a subsite. The {what} is created here and only this site and its subsites can use it. To use it everywhere in
      the site collection, open the root site ({schema.siteUrl}) and create it there.
    </MessageBar>
  ) : null

export default SubsiteWarning
