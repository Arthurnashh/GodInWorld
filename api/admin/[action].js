import { handleWithPath } from "../../lib/api-core.mjs"
export default (req, res) => handleWithPath(req, res, "/__admin/" + String(req.query.action || ""))
