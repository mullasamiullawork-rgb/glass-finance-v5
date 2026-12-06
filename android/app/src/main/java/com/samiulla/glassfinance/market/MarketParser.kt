package com.samiulla.glassfinance.market

import org.json.JSONObject

/** One parsed Yahoo Finance chart response. Prices are paise (rupees × 100). */
data class Quote(
    val price: Long,
    val prevClose: Long?,
    val marketTime: Long?,
    val exchange: String?,
    val name: String?,
    val points: List<Point>,
) {
    data class Point(val t: Long, val c: Long)
}

/** Pure parser for Yahoo Finance v8 chart JSON. No Android types — unit-testable on the JVM.
 *  Kept in parity with the JS mirror (GF.parseYahooChart) and tested against the same fixture. */
object MarketParser {
    fun parseChart(json: JSONObject): Quote? {
        val chart = json.optJSONObject("chart") ?: return null
        val result = chart.optJSONArray("result") ?: return null
        if (result.length() == 0) return null
        val r = result.optJSONObject(0) ?: return null
        val meta = r.optJSONObject("meta") ?: JSONObject()
        val indicators = r.optJSONObject("indicators") ?: JSONObject()
        val quoteArr = indicators.optJSONArray("quote") ?: return null
        if (quoteArr.length() == 0) return null
        val quote = quoteArr.optJSONObject(0) ?: return null
        val closes = quote.optJSONArray("close") ?: return null
        val ts = r.optJSONArray("timestamp") ?: return null
        val pts = ArrayList<Quote.Point>()
        val n = minOf(ts.length(), closes.length())
        for (i in 0 until n) {
            if (closes.isNull(i)) continue
            val c = closes.optDouble(i)
            val t = ts.optLong(i)
            if (t > 0 && c > 0) pts.add(Quote.Point(t, Math.round(c * 100)))
        }
        val price: Long? = when {
            meta.has("regularMarketPrice") -> Math.round(meta.optDouble("regularMarketPrice") * 100)
            pts.isNotEmpty() -> pts.last().c
            else -> null
        }
        if (price == null) return null
        val prev: Long? = when {
            meta.has("chartPreviousClose") -> Math.round(meta.optDouble("chartPreviousClose") * 100)
            meta.has("previousClose") -> Math.round(meta.optDouble("previousClose") * 100)
            else -> null
        }
        return Quote(
            price = price,
            prevClose = prev,
            marketTime = if (meta.has("regularMarketTime")) meta.optLong("regularMarketTime") else null,
            exchange = meta.optString("exchangeName").ifEmpty { meta.optString("exchange") }.ifEmpty { null },
            name = meta.optString("longName").ifEmpty { meta.optString("shortName") }.ifEmpty { null },
            points = pts,
        )
    }

    data class SearchHit(val symbol: String, val name: String, val exchange: String, val type: String)

    fun parseSearch(json: JSONObject): List<SearchHit> {
        val out = ArrayList<SearchHit>()
        val quotes = json.optJSONArray("quotes") ?: return out
        for (i in 0 until quotes.length()) {
            val q = quotes.optJSONObject(i) ?: continue
            val sym = q.optString("symbol")
            if (sym.isEmpty()) continue
            val exch = q.optString("exchange")
            // Only map the Indian exchanges we support; keep others for display.
            val mapped = when (exch) {
                "NSI", "NSE" -> "NSE"
                "BSE" -> "BSE"
                else -> exch
            }
            out.add(
                SearchHit(
                    symbol = sym,
                    name = q.optString("shortname").ifEmpty { q.optString("longname") },
                    exchange = mapped,
                    type = q.optString("quoteType", ""),
                )
            )
        }
        return out
    }
}
