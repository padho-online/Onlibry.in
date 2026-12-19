# BookAdminX quick start

1. Open **BookAdminX → Create book**. Choose an empty draft, a template, file import, or pasted JSON or HTML. Enter the title and review the generated slug under **Advanced information**.
2. Select **Add chapter / unit** in Book structure. Add a title and position. Select the chapter, then add a topic, section, theory block or question. Chapter-level content goes in its Overview topic.
3. In **Add question**, choose the destination and type, enter the prompt and answer, and add rich blocks or media if needed. **Save & add another** keeps the destination and type. Select an existing question in its topic to edit, reorder, move or duplicate it.
4. Select **Whole book**, a chapter, a topic or a question. Open **JSON Editor** or **HTML Editor** to see its current source, then validate, preview and apply. The destination ID is retained automatically. A selected question also has answer-only source controls. Use **Examples & schema** to copy working structures from inside the editor.
5. Choose **Import** to upload or paste. Set the scope and destination, then choose append, insert or replace where supported. Review the preview before importing. Use **Export** to download the selected scope, or copy source from the editor.
6. Use **Draft preview**, then **Save draft** and **Publish saved draft**. To revise an existing publication, save and use **Publish update**. Open **Settings → Versions** to copy a previous publication into the draft.
7. To remove a title, open **Delete book**. Unpublish live titles, review the impact, and enter the exact slug when deletion is available. Archive titles with protected reader records. Refer commercial dependencies to the SubscriptionX administrator before retiring access.

## Complete book JSON

```json
{
  "title": "Motion practice",
  "slug": "motion-practice",
  "category": "Physics",
  "content": {
    "schemaVersion": 1,
    "bookType": "question-answer",
    "units": [{
      "id": "motion",
      "title": "Linear motion",
      "topics": [{
        "id": "speed",
        "title": "Speed",
        "blocks": [{
          "id": "speed-1",
          "type": "question",
          "text": "A runner travels 100 m in 20 s. What is the average speed?",
          "questionMeta": { "kind": "numerical", "marks": 2 },
          "answer": "5 m/s.",
          "answerBlocks": [{ "id": "speed-equation", "type": "equation", "text": "v=100/20=5" }]
        }]
      }]
    }]
  }
}
```

## Chapter HTML

Use **Import → HTML → Single chapter**. Change the example IDs if you already have these IDs in the destination.

```html
<section data-unit="energy">
  <h2>Energy</h2>
  <section data-topic="work">
    <h3>Work</h3>
    <div data-block="work-1" data-type="question">
      <p>When does a constant force do positive work?</p>
      <p data-answer="">When it has a positive component along the displacement.</p>
    </div>
  </section>
</section>
```

Use `<article data-schema-version="1" data-book-type="textbook">` around chapter sections for complete book HTML. Start from an export when preserving title, slug, metadata or book settings. Use `data-type="rich-text"` or `data-type="html"` for supported markup inside a block and escape the markup inside the structured text element.

## Pasting ordinary HTML

In **Import → HTML** or the whole-book **HTML Editor**, paste a regular HTML document or snippet. A heading can supply the title for a new draft. Paragraphs, lists, emphasis and code formatting are imported as clean content blocks. Use an Onlibry export when you need to retain book metadata, chapter and question IDs, or interactivity. You can also paste Books JSON with a units array without specifying the default schema version or book type.
