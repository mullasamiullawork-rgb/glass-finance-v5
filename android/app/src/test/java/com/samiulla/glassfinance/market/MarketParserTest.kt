package com.samiulla.glassfinance.market

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/** Same fixture as the web tests (tests/web/v5.test.mjs) — both layers must agree. */
class MarketParserTest {
    private val fixture = """
        {"chart":{"result":[{
          "meta":{"symbol":"RELIANCE.NS","regularMarketPrice":2500.5,"chartPreviousClose":2400.0,
            "regularMarketTime":1767513000,"exchangeName":"NSI","longName":"Reliance Industries"},
          "timestamp":[1767512700,1767512880,1767512940],
          "indicators":{"quote":[{"close":[2498.1,null,2500.5]}]}
        }]}}
    """.trimIndent()

    @Test fun parsesPricePrevCloseAndPoints() {
        val q = MarketParser.parseChart(JSONObject(fixture))
        assertNotNull(q)
        assertEquals(250050L, q!!.price)
        assertEquals(240000L, q.prevClose)
        assertEquals(2, q.points.size) // null close skipped
        assertEquals(1767512940L, q.points[1].t)
        assertEquals(250050L, q.points[1].c)
        assertEquals("NSI", q.exchange)
        assertEquals("Reliance Industries", q.name)
    }

    @Test fun rejectsErrorResponses() {
        assertNull(MarketParser.parseChart(JSONObject("""{"chart":{"result":null,"error":"Not Found"}}""")))
        assertNull(MarketParser.parseChart(JSONObject("""{"chart":{"result":[]}}""")))
        assertNull(MarketParser.parseChart(JSONObject("""{}""")))
    }

    @Test fun searchParsesAndMapsExchanges() {
        val json = JSONObject("""{"quotes":[
            {"symbol":"RELIANCE.NS","shortname":"Reliance Industries","exchange":"NSI","quoteType":"EQUITY"},
            {"symbol":"TCS.BO","shortname":"Tata Consultancy","exchange":"BSE","quoteType":"EQUITY"},
            {"symbol":"","shortname":"bad"}]}""")
        val hits = MarketParser.parseSearch(json)
        assertEquals(2, hits.size)
        assertEquals("NSE", hits[0].exchange)
        assertEquals("BSE", hits[1].exchange)
    }
}
