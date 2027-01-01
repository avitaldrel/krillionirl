import { store } from '../db.mjs'
import { decodePhoto, photoId } from '../rules.mjs'

export async function getPhoto(req, res, db) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  const id = req.query.id
  if (!['GET', 'HEAD'].includes(req.method) || typeof id !== 'string' || !photoId.test(id))
    return res.status(404).end()
  try {
    const data = (await db.photos([id])).get(id)
    if (!data) return res.status(404).end()
    const { type, bytes } = decodePhoto(data)
    res.setHeader('Content-Type', type)
    res.setHeader('Cache-Control', 'private, max-age=600')
    return res.status(200).end(req.method === 'HEAD' ? undefined : bytes)
  } catch (error) {
    return res.status(error.status === 400 ? 404 : 503).end()
  }
}

export default (req, res) => getPhoto(req, res, store)
