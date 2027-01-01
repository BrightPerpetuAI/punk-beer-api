import { Router } from 'express';
import {
  parseBeerId,
  parseRatingBody,
  parseRatingsPage,
  parseSearchName,
  requireJsonContentType,
} from '../validation/beers.js';

/**
 * @param {{ beerService: import('../services/beer-service.js').BeerService, store: { insertRating: Function, listRatingsPage: Function, getRatingStats: Function } }} deps
 */
export function createBeersRouter({ beerService, store }) {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const name = parseSearchName(req.query.name);
      const result = await beerService.searchByName(name);
      res.set('X-Cache', result.cacheHit ? 'HIT' : 'MISS');
      res.status(200).json({
        query: result.query,
        count: result.count,
        beers: result.beers,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/:id/ratings', async (req, res, next) => {
    try {
      const beerId = parseBeerId(req.params.id);
      const { limit, offset } = parseRatingsPage(req.query);
      const existence = await beerService.ensureBeerExists(beerId);
      res.set('X-Cache', existence.cacheHit ? 'HIT' : 'MISS');

      const { count, average } = store.getRatingStats(beerId);
      const ratings = store.listRatingsPage(beerId, { limit, offset });
      const nextOffset = offset + ratings.length < count ? offset + limit : null;

      if (nextOffset !== null) {
        const next = `/api/beers/${beerId}/ratings?limit=${limit}&offset=${nextOffset}`;
        res.set('Link', `<${next}>; rel="next"`);
      }

      res.status(200).json({
        beer_id: beerId,
        count,
        average,
        limit,
        offset,
        next_offset: nextOffset,
        ratings,
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/:id/ratings', async (req, res, next) => {
    try {
      requireJsonContentType(req);
      const beerId = parseBeerId(req.params.id);
      const payload = parseRatingBody(req.body);
      const existence = await beerService.ensureBeerExists(beerId);
      res.set('X-Cache', existence.cacheHit ? 'HIT' : 'MISS');

      const created = store.insertRating({
        beerId,
        rating: payload.rating,
        comments: payload.comments,
        userEmail: req.userEmail,
        createdAt: new Date().toISOString(),
      });

      res.set('Location', `/api/beers/${beerId}/ratings`);
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
