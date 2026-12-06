package com.samiulla.glassfinance.market

import android.util.Log
import com.getcapacitor.*
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

/** Yahoo Finance (free, keyless) market data for NSE/BSE.
 *
 * Network work happens here — never in the WebView — so the app's CSP and CORS
 * rules are irrelevant, and no API key exists in frontend code. The free Yahoo
 * quotes are typically delayed ~15 minutes versus the exchange; the web layer
 * labels them "Delayed" and never calls them real-time.
 *
 * Rate-limit courtesy: requests are sequential with a pause between symbols.
 * Errors are returned as {ok:false, error:"…"} per symbol; the web layer keeps
 * the last cached price and says so.
 */
@CapacitorPlugin(name = "MarketData")
class MarketDataPlugin : Plugin() {
    private val exec = Executors.newSingleThreadExecutor { r -> Thread(r, "market-data") }
    private val ua = "Mozilla/5.0 (Linux; Android 15)"

    private fun bg(call: PluginCall, block: () -> Unit) = exec.execute {
        try { block() } catch (e: Exception) {
            Log.w("MarketData", "fetch failed", e)
            call.reject(e.message ?: e.javaClass.simpleName)
        }
    }

    private fun errResult(msg: String) = JSObject().put("ok", false).put("error", msg)

    private fun quoteToJs(q: Quote): JSObject {
        val pts = JSArray()
        val last = q.points.size
        val step = if (last > 800) (last / 800.0).ceilToInt() else 1
        var i = 0
        while (i < last) {
            val p = q.points[i]
            pts.put(JSObject().put("t", p.t).put("c", p.c))
            i += step
        }
        val o = JSObject()
            .put("ok", true)
            .put("price", q.price)
            .put("prevClose", q.prevClose ?: JSONObject.NULL)
            .put("dayChange", q.prevClose?.let { q.price - it } ?: JSONObject.NULL)
            .put("dayChangePct", q.prevClose?.let { (q.price - it).toDouble() / it * 100 } ?: JSONObject.NULL)
            .put("marketTime", q.marketTime ?: JSONObject.NULL)
            .put("exchange", q.exchange ?: JSONObject.NULL)
            .put("name", q.name ?: JSONObject.NULL)
            .put("points", pts)
        return o
    }

    private fun fetchJson(url: String): JSONObject {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 10_000
            setRequestProperty("User-Agent", ua)
            setRequestProperty("Accept", "application/json")
        }
        val code = conn.responseCode
        if (code == 429) throw IOException("rate-limited (429) — try again in a minute")
        if (code == 403) throw IOException("provider blocked this request (403)")
        if (code == 404) throw IOException("unknown symbol (404)")
        if (code !in 200..299) throw IOException("provider HTTP $code")
        val body = conn.inputStream.bufferedReader().use { it.readText() }
        return JSONObject(body)
    }

    private fun chartUrl(symbol: String, range: String, interval: String) =
        "https://query2.finance.yahoo.com/v8/finance/chart/" +
            URLEncoder.encode(symbol, "UTF-8") + "?range=$range&interval=$interval"

    @PluginMethod
    fun fetchChart(call: PluginCall) = bg(call) {
        val symbol = (call.getString("symbol") ?: "").trim()
        val range = call.getString("range") ?: "1mo"
        val interval = call.getString("interval") ?: "1d"
        if (symbol.isEmpty()) { call.resolve(errResult("missing symbol")); return@bg }
        try {
            val q = MarketParser.parseChart(fetchJson(chartUrl(symbol, range, interval)))
            call.resolve(q?.let { quoteToJs(it) } ?: errResult("no data for $symbol"))
        } catch (e: IOException) {
            call.resolve(errResult(e.message ?: "network error"))
        }
    }

    @PluginMethod
    fun fetchMany(call: PluginCall) = bg(call) {
        val arr = call.getArray("symbols") ?: JSArray()
        val range = call.getString("range") ?: "5d"
        val interval = call.getString("interval") ?: "15m"
        val results = JSObject()
        for (i in 0 until arr.length()) {
            val sym = arr.optString(i).trim()
            if (sym.isEmpty()) continue
            try {
                val q = MarketParser.parseChart(fetchJson(chartUrl(sym, range, interval)))
                results.put(sym, q?.let { quoteToJs(it) } ?: errResult("no data — check the symbol"))
            } catch (e: IOException) {
                results.put(sym, errResult(e.message ?: "network error"))
            }
            if (i < arr.length() - 1) Thread.sleep(400) // stay well under Yahoo's rate limit
        }
        call.resolve(JSObject().put("results", results))
    }

    @PluginMethod
    fun search(call: PluginCall) = bg(call) {
        val q = (call.getString("query") ?: "").trim()
        if (q.isEmpty()) { call.resolve(JSObject().put("results", JSArray())); return@bg }
        try {
            val url = "https://query2.finance.yahoo.com/v1/finance/search?q=" +
                URLEncoder.encode(q, "UTF-8") + "&quotesCount=10&newsCount=0"
            val hits = MarketParser.parseSearch(fetchJson(url))
            val arr = JSArray()
            hits.forEach { h ->
                arr.put(JSObject().put("symbol", h.symbol).put("name", h.name)
                    .put("exchange", h.exchange).put("type", h.type))
            }
            call.resolve(JSObject().put("results", arr))
        } catch (e: IOException) {
            call.resolve(errResult(e.message ?: "search unavailable"))
        }
    }
}

private fun Double.ceilToInt() = Math.ceil(this).toInt()
