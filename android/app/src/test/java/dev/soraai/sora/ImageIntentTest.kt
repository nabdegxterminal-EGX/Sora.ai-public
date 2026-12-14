package dev.soraai.sora

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Guards the local fallback classifier. The bug these cover: a message that only mentions an image,
 * or a question about Sora itself, must never be sent as a picture request.
 */
class ImageIntentTest {

    @Test
    fun asksForAPicture() {
        assertTrue(ImageIntent.looksLike("draw a red fox in the snow"))
        assertTrue(ImageIntent.looksLike("create an image of a cat wearing sunglasses"))
        assertTrue(ImageIntent.looksLike("make me a logo for a coffee shop"))
        assertTrue(ImageIntent.looksLike("ارسملي لوجو لشركة قهوة"))
        assertTrue(ImageIntent.looksLike("اعمل صورة قطة بتشرب قهوة"))
    }

    @Test
    fun questionsAreNotPictureRequests() {
        assertFalse(ImageIntent.looksLike("what's your name"))
        assertFalse(ImageIntent.looksLike("مين انت"))
        assertFalse(ImageIntent.looksLike("explain XSS with a real example"))
        assertFalse(ImageIntent.looksLike("write a python port scanner"))
        assertFalse(ImageIntent.looksLike("لخصلي المحادثة"))
        assertFalse(ImageIntent.looksLike(""))
    }
}
