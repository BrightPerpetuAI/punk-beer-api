import { Router } from 'express';
import {
  parseBeerId,
  parseRatingBody,
  parseSearchName,
  requireJsonContentType,
} from '../validation/beers.js';

/**
 * @param {{ beerService: import('../services/beer-service.js').BeerService, store: { insertRating: Function, listRatings: Function } }} deps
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
      const existence = await beerService.ensureBeerExists(beerId);
      res.set('X-Cache', existence.cacheHit ? 'HIT' : 'MISS');

      const ratings = store.listRatings(beerId);
      const count = ratings.length;
      const average =
        count === 0
          ? null
          : Math.round((ratings.reduce((sum, item) => sum + item.rating, 0) / count) * 100) / 100;

      res.status(200).json({
        beer_id: beerId,
        count,
        average,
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
