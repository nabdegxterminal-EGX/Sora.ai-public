package dev.soraai.sora

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.graphics.Typeface
import android.util.Base64
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.text.method.LinkMovementMethod
import android.text.util.Linkify
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.recyclerview.widget.RecyclerView

class ChatAdapter : RecyclerView.Adapter<ChatAdapter.Holder>() {

    private val items = ArrayList<ChatMsg>()

    /** Fired on long-press with the item position and the message, for copy / listen / regenerate. */
    var onLongPress: ((Int, ChatMsg) -> Unit)? = null

    /** The action row under an answer, the way the reference puts it: copy, regenerate, listen. */
    var onCopy: ((ChatMsg) -> Unit)? = null
    var onRegenerate: ((ChatMsg) -> Unit)? = null
    var onListen: ((ChatMsg) -> Unit)? = null

    fun setAll(list: List<ChatMsg>) {
        items.clear()
        items.addAll(list)
        notifyDataSetChanged()
    }

    fun add(msg: ChatMsg) {
        items.add(if (msg.createdAt > 0) msg else msg.copy(createdAt = System.currentTimeMillis()))
        notifyItemInserted(items.size - 1)
    }

    fun replaceLast(msg: ChatMsg) {
        if (items.isEmpty()) return
        val last = items.size - 1
        val stamp = if (msg.createdAt > 0) msg.createdAt else items[last].createdAt.takeIf { it > 0 } ?: System.currentTimeMillis()
        items[last] = if (msg.createdAt > 0) msg else msg.copy(createdAt = stamp)
        notifyItemChanged(last)
    }

    fun removeLast() {
        if (items.isEmpty()) return
        val last = items.size - 1
        items.removeAt(last)
        notifyItemRemoved(last)
    }

    fun snapshot(): List<ChatMsg> = items.toList()

    /** Keep the first [keep] messages and drop the rest (used by regenerate). */
    fun truncateTo(keep: Int) {
        if (keep >= items.size) return
        val removed = items.size - keep
        while (items.size > keep) items.removeAt(items.size - 1)
        notifyItemRangeRemoved(keep, removed)
    }

    override fun getItemCount(): Int = items.size

    override fun getItemViewType(position: Int): Int =
        if (items[position].role == "user") TYPE_USER else TYPE_AI

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val layout = if (viewType == TYPE_USER) R.layout.item_msg_user else R.layout.item_msg_ai
        return Holder(LayoutInflater.from(parent.context).inflate(layout, parent, false))
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val item = items[position]
        holder.itemView.setOnLongClickListener {
            if (item.pending) return@setOnLongClickListener false
            onLongPress?.invoke(position, item)
            true
        }
        val text = holder.itemView.findViewById<TextView>(R.id.text)
        val image = holder.itemView.findViewById<ImageView?>(R.id.image)
        if (image != null) {
            if (item.imageData.isNotEmpty()) {
                val bytes = try {
                    Base64.decode(item.imageData, Base64.DEFAULT)
                } catch (e: Exception) {
                    null
                }
                val bitmap = bytes?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
                if (bitmap != null) {
                    image.setImageBitmap(bitmap)
                    image.visibility = View.VISIBLE
                } else {
                    image.visibility = View.GONE
                }
            } else {
                image.visibility = View.GONE
            }
            text.visibility = if (item.imageData.isNotEmpty() && item.content.isBlank()) View.GONE else View.VISIBLE
        }
        val blocks = holder.itemView.findViewById<LinearLayout?>(R.id.blocks)
        val hasBlocks = blocks != null && !item.pending && item.role != "user" && item.content.contains("```")
        if (blocks != null) {
            blocks.visibility = if (hasBlocks) View.VISIBLE else View.GONE
            if (hasBlocks) bindBlocks(blocks, item.content) else blocks.removeAllViews()
        }
        if (hasBlocks) {
            // The cards carry the answer; the plain text view stays out of the way.
            text.visibility = View.GONE
            if (image != null && item.imageData.isEmpty()) image.visibility = View.GONE
        }
        if (item.pending) {
            text.text = "…"
            text.alpha = 0.55f
        } else if (item.role == "user") {
            text.text = item.content
            text.alpha = if (item.queued) 0.62f else 1f
        } else {
            text.text = Markdown.render(item.content)
            text.alpha = 1f
            // Source URLs in an answer are real links: tapping one opens it.
            Linkify.addLinks(text, Linkify.WEB_URLS)
            text.movementMethod = LinkMovementMethod.getInstance()
        }

        val state = holder.itemView.findViewById<TextView?>(R.id.state)
        if (state != null) {
            // A message written with no connection says so, in its own line under the bubble.
            state.visibility = if (item.queued) View.VISIBLE else View.GONE
            if (item.queued) state.text = holder.itemView.context.getString(R.string.msg_queued)
        }

        val actions = holder.itemView.findViewById<View?>(R.id.actions)
        if (actions != null) {
            val isAnswer = item.role != "user" && !item.pending
            actions.visibility = if (isAnswer) View.VISIBLE else View.GONE
            if (isAnswer) {
                holder.itemView.findViewById<View>(R.id.actCopy).setOnClickListener { onCopy?.invoke(item) }
                holder.itemView.findViewById<View>(R.id.actRegenerate).setOnClickListener { onRegenerate?.invoke(item) }
                holder.itemView.findViewById<View>(R.id.actListen).setOnClickListener { onListen?.invoke(item) }
            }
        }
    }

    /**
     * Draws an answer that contains fenced blocks: prose as it is, and each fence as a card with
     * a label row (copy, share, then what the block is) over either monospaced code that scrolls
     * sideways or wrapped prose.
     */
    private fun bindBlocks(container: LinearLayout, content: String) {
        container.removeAllViews()
        val ctx = container.context
        Markdown.blocks(content).forEach { block ->
            if (block.kind == Markdown.Kind.PROSE) {
                val tv = TextView(ctx)
                tv.text = Markdown.render(block.text)
                tv.setTextColor(ctx.getColor(R.color.fg))
                tv.textSize = 15f
                tv.setLineSpacing(dp(ctx, 2).toFloat(), 1f)
                tv.textDirection = View.TEXT_DIRECTION_FIRST_STRONG
                tv.textAlignment = View.TEXT_ALIGNMENT_VIEW_START
                tv.setTextIsSelectable(true)
                Linkify.addLinks(tv, Linkify.WEB_URLS)
                tv.movementMethod = LinkMovementMethod.getInstance()
                container.addView(tv)
            } else {
                container.addView(blockCard(ctx, block))
            }
        }
    }

    private fun blockCard(ctx: Context, block: Markdown.Block): LinearLayout {
        val card = LinearLayout(ctx)
        card.orientation = LinearLayout.VERTICAL
        card.setBackgroundResource(R.drawable.card_bg)
        val cardParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        )
        cardParams.topMargin = dp(ctx, 8)
        cardParams.bottomMargin = dp(ctx, 4)
        card.layoutParams = cardParams

        val header = LinearLayout(ctx)
        header.orientation = LinearLayout.HORIZONTAL
        header.gravity = android.view.Gravity.CENTER_VERTICAL
        header.setPadding(dp(ctx, 6), dp(ctx, 4), dp(ctx, 10), dp(ctx, 2))

        header.addView(iconButton(ctx, R.drawable.ic_copy, R.string.block_copy) {
            val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText(ctx.getString(R.string.block_code), block.text))
            Toast.makeText(ctx, ctx.getString(R.string.block_copied), Toast.LENGTH_SHORT).show()
        })
        header.addView(iconButton(ctx, R.drawable.ic_share, R.string.block_share) {
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, block.text)
            }
            ctx.startActivity(Intent.createChooser(send, ctx.getString(R.string.block_share)))
        })

        val label = TextView(ctx)
        label.text = ctx.getString(
            when (block.kind) {
                Markdown.Kind.PROMPT -> R.string.block_prompt
                Markdown.Kind.WRITING -> R.string.block_writing
                else -> R.string.block_code
            }
        )
        label.textSize = 11f
        label.setTextColor(ctx.getColor(R.color.muted))
        label.gravity = android.view.Gravity.END
        val labelParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        label.layoutParams = labelParams
        header.addView(label)
        card.addView(header)

        if (block.kind == Markdown.Kind.CODE) {
            val scroll = HorizontalScrollView(ctx)
            scroll.isFillViewport = false
            val code = TextView(ctx)
            code.text = block.text
            code.typeface = Typeface.MONOSPACE
            code.textSize = 12f
            code.setTextColor(ctx.getColor(R.color.fg))
            code.setHorizontallyScrolling(true)
            code.setTextIsSelectable(true)
            code.setLineSpacing(dp(ctx, 2).toFloat(), 1f)
            code.setPadding(dp(ctx, 12), dp(ctx, 8), dp(ctx, 12), dp(ctx, 12))
            scroll.addView(code)
            card.addView(scroll)
        } else {
            // A prompt or a piece of writing is read, not executed: wrapped, never scrolled sideways.
            val body = TextView(ctx)
            body.text = block.text
            body.textSize = 14f
            body.setTextColor(ctx.getColor(R.color.fg))
            body.setTextIsSelectable(true)
            body.textDirection = View.TEXT_DIRECTION_FIRST_STRONG
            body.textAlignment = View.TEXT_ALIGNMENT_VIEW_START
            body.setLineSpacing(dp(ctx, 2).toFloat(), 1f)
            body.setPadding(dp(ctx, 12), dp(ctx, 8), dp(ctx, 12), dp(ctx, 12))
            card.addView(body)
        }
        return card
    }

    private fun iconButton(ctx: Context, icon: Int, description: Int, onClick: () -> Unit): ImageView {
        val view = ImageView(ctx)
        view.setImageResource(icon)
        view.setColorFilter(ctx.getColor(R.color.muted))
        view.contentDescription = ctx.getString(description)
        view.setPadding(dp(ctx, 7), dp(ctx, 7), dp(ctx, 7), dp(ctx, 7))
        view.layoutParams = LinearLayout.LayoutParams(dp(ctx, 32), dp(ctx, 32))
        view.isClickable = true
        view.isFocusable = true
        view.background = ctx.getDrawable(android.R.drawable.list_selector_background)
        view.setOnClickListener { onClick() }
        return view
    }

    private fun dp(ctx: Context, value: Int): Int =
        (value * ctx.resources.displayMetrics.density).toInt()

    class Holder(view: View) : RecyclerView.ViewHolder(view)

    companion object {
        private const val TYPE_USER = 0
        private const val TYPE_AI = 1
    }
}
