import { describe, expect, it } from 'vitest'
import { liraInput, liraToKurus, pctInput, toBps } from './marketer-types'
import { filenameFromDisposition } from '../../lib/api'

describe('pazarlamacı programı girdileri', () => {
  it('TL girdisini kuruşa çevirir', () => {
    expect(liraToKurus('1500')).toBe(150000)
    expect(liraToKurus('1.500')).toBe(150000)
    expect(liraToKurus('1.500,50')).toBe(150050)
    expect(liraToKurus('12,5')).toBe(1250)
    expect(liraToKurus('0')).toBe(0)
    expect(liraToKurus('')).toBeNull()
    expect(liraToKurus('-5')).toBeNull()
    expect(liraToKurus('abc')).toBeNull()
  })

  it('yüzdeyi baz puana çevirir', () => {
    expect(toBps('10')).toBe(1000)
    expect(toBps('12,5')).toBe(1250)
    expect(toBps('101')).toBeNull()
    expect(toBps('')).toBeNull()
  })

  it('sunucu değerini forma geri yazar', () => {
    expect(liraInput(150050)).toBe('1500,5')
    expect(pctInput(1250)).toBe('12,5')
  })
})

describe('filenameFromDisposition', () => {
  it('gobit CSV başlığından dosya adını okur', () => {
    expect(filenameFromDisposition('attachment; filename="pazarlamaci-ekstre-ABC-2026-11.csv"')).toBe(
      'pazarlamaci-ekstre-ABC-2026-11.csv'
    )
  })
  it("filename* (UTF-8) önceliklidir", () => {
    expect(filenameFromDisposition("attachment; filename=\"a.csv\"; filename*=UTF-8''ekstre%20%C3%B6.csv")).toBe('ekstre ö.csv')
  })
  it('başlık yoksa null', () => {
    expect(filenameFromDisposition(null)).toBeNull()
    expect(filenameFromDisposition('attachment')).toBeNull()
  })
})
