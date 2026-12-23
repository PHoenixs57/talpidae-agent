// Coordinates are always relative to the upright original, even when previewing a crop.
const coordinate=value=>Number.isFinite(value) && value>=0 && value<=1000

export function validRegion(region) {
  return region && [region.x,region.y,region.w,region.h].every(coordinate) &&
    region.w>0 && region.h>0 && region.x+region.w<=1000 && region.y+region.h<=1000
}

function validPoint(point) {
  return coordinate(point?.x) && coordinate(point.y)
}

export function toothPoints(figure) {
  if (!['upper','lower'].includes(figure?.jaw) || figure.measurement || !Array.isArray(figure.marks)) return []
  return figure.marks.filter(point=>validPoint(point) && point.x2==null && point.y2==null)
}

export function normalizePoints(points,width,height) {
  if (!Array.isArray(points) || !(width>0 && height>0)) return []
  const result=[]
  for (const point of points) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point.y)) return []
    const mapped={x:point.x/width*1000,y:point.y/height*1000}
    if (!validPoint(mapped)) return []
    result.push(mapped)
  }
  return result
}

export function measurementPoints({marks,measurement}) {
  if (!measurement) return []
  if (Array.isArray(marks) && marks.length===4 && marks.every(validPoint)) return marks
  const {width,height,length}=measurement
  return length?.length===4?normalizePoints(length,width,height):[]
}

export function overlay({region,marks,measurement},width,height) {
  const x=value=>value*width/1000
  const y=value=>value*height/1000
  const unit=Math.max(width,height)/620
  const stroke=2.5*unit
  const ink='#ffed68'
  const shapes=[]
  if (validRegion(region)) {
    for (const [color,size] of [['#332810',4],[ink,2.4]]) {
      shapes.push(`<rect x="${x(region.x)}" y="${y(region.y)}" width="${x(region.w)}" height="${y(region.h)}" fill="none" stroke="${color}" stroke-width="${size*unit}"/>`)
    }
  }
  const points=measurement?measurementPoints({marks,measurement}):Array.isArray(marks)?marks:[]
  points.forEach((point,i)=>{
    if (!validPoint(point)) return
    const left=x(point.x),top=y(point.y)
    if (measurement) {
      const color=i<2?'#ec9036':'#20c296'
      if (i%2) shapes.push(`<path d="M${x(points[i-1].x)} ${y(points[i-1].y)} L${left} ${top}" stroke="${color}" stroke-width="${stroke}"/>`)
      shapes.push(`<circle cx="${left}" cy="${top}" r="${4*unit}" fill="${color}" stroke="white" stroke-width="${unit}"/>`)
      return
    }
    if (point.x2!=null || point.y2!=null) {
      if (!coordinate(point.x2) || !coordinate(point.y2)) return
      const endX=x(point.x2),endY=y(point.y2)
      const angle=Math.atan2(endY-top,endX-left)*180/Math.PI
      shapes.push(`<path d="M${left} ${top} L${endX} ${endY}" stroke="${ink}" stroke-width="${stroke}"/>
        <path d="M0 0 L-14 -6 L-14 6 Z" fill="${ink}" transform="translate(${endX} ${endY}) rotate(${angle}) scale(${unit})"/>`)
    }
    shapes.push(`<circle cx="${left}" cy="${top}" r="${10*unit}" fill="#085a48" stroke="white" stroke-width="${1.5*unit}"/>
      <text x="${left}" y="${top+4*unit}" text-anchor="middle" font-size="${12*unit}" font-weight="bold" font-family="sans-serif" fill="white">${i+1}</text>`)
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapes.join('')}</svg>`
}
