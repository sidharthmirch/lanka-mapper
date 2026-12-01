// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import L from 'leaflet'
import { applyGeoJsonStyle } from './geoJsonStyleSync'

// The map keeps one GeoJSON layer mounted across data changes and restyles it in
// place. Hover mouseout calls resetStyle(), which reads layer.options.style, so a
// plain setStyle() would snap hovered regions back to the colours from mount time.
it('makes resetStyle() restore the latest style, not the one the layer mounted with', () => {
  const feature: GeoJSON.Feature = {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]] },
  }
  const layer = L.geoJSON(feature, { style: () => ({ color: '#000001' }) })
  const region = layer.getLayers()[0] as L.Path

  applyGeoJsonStyle(layer, () => ({ color: '#000002' }))
  region.setStyle({ color: '#ffffff' }) // hover highlight
  layer.resetStyle(region) // mouseout

  expect(region.options.color).toBe('#000002')
})
