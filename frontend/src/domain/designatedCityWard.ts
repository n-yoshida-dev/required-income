/**
 * 政令指定都市の区と、その市の対応。
 *
 * 入力の候補には「札幌市中央区」のような区も並ぶ（総務省の団体コードの一覧に区のコードがあるため）。
 * 国保の料率と住民税の率は市で 1 つで、区ごとには変わらない。料率の表（`data/tax/*.json`）も市のコードだけを持つので、
 * 区のコードのまま表を引くと「表に無い自治体」になり、別の市の料率で概算してしまう（T38）。
 * そこで税・国保の表を引く前に、区のコードを市のコードに直す。利用者が選んだ区のコード（保存・表示）はそのまま残す。
 *
 * 対応は、団体コードの一覧の名前から組み立てる（区は「横浜市鶴見区」のように市の名前で始まる）。
 * コードの並びから推し量らないのは、市と区の番号の付き方が市ごとに違う（大阪市 27100 の区は 27102〜、堺市は 27140 の区が 27141〜）ため。
 */

import type { DesignatedCityWardTable, MunicipalityCode } from './types'

/** 団体コードの一覧の 1 件（`data/municipality/codes.json` の `values` の形） */
export type MunicipalityName = { name: string; prefecture: string }

/**
 * 団体コードの一覧から、政令指定都市の区 → 市の対応を作る。
 *
 * 名前が「区」で終わり、同じ都道府県に「（区の名前の頭）市」がちょうど 1 つある物を区とみなす。
 * 東京都の特別区（「千代田区」など）は市の名前で始まらないので入らない（特別区はそれぞれが課税する自治体）。
 *
 * @throws {RangeError} 1 つの区に市の候補が 2 つ以上あるとき（一覧の形が想定と違う）
 */
export function buildDesignatedCityWardTable(
  codes: Readonly<Record<MunicipalityCode, MunicipalityName>>,
): DesignatedCityWardTable {
  // 都道府県と市の名前 → 市のコード
  const cityCodeByName = new Map<string, MunicipalityCode>()
  for (const [code, entry] of Object.entries(codes)) {
    if (entry.name.endsWith('市')) {
      cityCodeByName.set(cityKey(entry.prefecture, entry.name), code)
    }
  }

  const table: Record<MunicipalityCode, MunicipalityCode> = {}
  for (const [code, entry] of Object.entries(codes)) {
    if (!entry.name.endsWith('区')) continue
    // 名前の中の「市」で切った頭の部分ごとに、同じ都道府県の市があるかを見る
    const parents = new Set<MunicipalityCode>()
    for (
      let index = entry.name.indexOf('市');
      index !== -1;
      index = entry.name.indexOf('市', index + 1)
    ) {
      const parent = cityCodeByName.get(cityKey(entry.prefecture, entry.name.slice(0, index + 1)))
      if (parent !== undefined && parent !== code) parents.add(parent)
    }
    if (parents.size > 1) {
      throw new RangeError(`区の市が 1 つに決まりません: ${code} ${entry.name}`)
    }
    const [parent] = parents
    if (parent !== undefined) table[code] = parent
  }
  return table
}

/**
 * 税・国保の表を引くときの自治体のコード。政令指定都市の区なら市のコード、それ以外はそのまま
 */
export function taxMunicipalityOf(
  code: MunicipalityCode,
  wards: DesignatedCityWardTable,
): MunicipalityCode {
  return wards[code] ?? code
}

/** 都道府県と名前を 1 つのキーにする（同じ名前の市が別の県にある：府中市など） */
function cityKey(prefecture: string, name: string): string {
  return `${prefecture}\u0000${name}`
}
