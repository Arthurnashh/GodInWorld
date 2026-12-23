import { handleWithPath } from "../../lib/api-core.mjs"
export default (req, res) => handleWithPath(req, res, "/__site/" + String(req.query.action || ""))
