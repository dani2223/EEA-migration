// У пакета нет готовых типов, описываем только то, что используем
declare module "topojson-client" {
  import type { Feature, FeatureCollection, Geometry } from "geojson";
  export function feature(topology: unknown, object: unknown): FeatureCollection<Geometry> | Feature<Geometry>;
}
