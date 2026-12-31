import { hosted } from '../hosted.mjs'

export default { fetch: hosted(process.env) }
