// Made-up green points for the sample course "Harbor Links" (holes 1 to 3), placed at sea off a made-up coast.
// For the local backend, the design lab and the browser walk-through only. No real course data.
import type { CourseGeometryView } from '../courses/rangefinder';

const green = (hole: number, lat: number) => ({
  hole,
  body: { hole, tees: {}, fairway: null, hazards: [], green: { front: { lat: lat - 0.00012, lng: -70.5 }, center: { lat, lng: -70.5 }, back: { lat: lat + 0.00012, lng: -70.5 }, outline: null } },
});

export const SAMPLE_GREENS: Record<string, CourseGeometryView> = {
  harbor: { courseId: 'harbor', holes: [green(1, 40.0014), green(2, 40.004), green(3, 40.008)] },
};
