//! Stock changes only here (CLAUDE.md rule 3): one conditional `UPDATE`, never read-then-write, and always a row in
//! `stock_movements`. The caller gives the transaction.

use sqlx::PgConnection;
use uuid::Uuid;

#[derive(Debug, thiserror::Error)]
pub enum CountError {
    #[error(
        "Some pieces are held for orders: the count cannot be lower than that, and counting cannot stop"
    )]
    Held,
    #[error("No such variant")]
    NoSuchVariant,
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

/// A count by hand: `Some(n)` pieces are on the shelf now, or `None` to stop counting this variant.
pub async fn set_count(
    transaction: &mut PgConnection,
    variant: Uuid,
    count: Option<i32>,
    staff: Uuid,
) -> Result<(), CountError> {
    // `before` locks the row and remembers what was there, in the same statement as the change
    let changed: Option<i32> = sqlx::query_scalar(
        "WITH before AS (SELECT id, on_hand FROM variants WHERE id = $1 AND deleted_at IS NULL FOR UPDATE)
         UPDATE variants v SET on_hand = COALESCE($2, 0), stock_tracked = $2::integer IS NOT NULL, updated_at = now()
         FROM before
         WHERE v.id = before.id AND CASE WHEN $2::integer IS NULL THEN v.reserved = 0 ELSE $2 >= v.reserved END
         RETURNING v.on_hand - before.on_hand",
    )
    .bind(variant)
    .bind(count)
    .fetch_optional(&mut *transaction)
    .await?;

    let Some(delta) = changed else {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM variants WHERE id = $1 AND deleted_at IS NULL)",
        )
        .bind(variant)
        .fetch_one(transaction)
        .await?;
        return Err(if exists {
            CountError::Held
        } else {
            CountError::NoSuchVariant
        });
    };

    sqlx::query(
        "INSERT INTO stock_movements (id, variant_id, on_hand_delta, reserved_delta, reason, staff_id)
         VALUES ($1, $2, $3, 0, 'count', $4)",
    )
    .bind(Uuid::now_v7())
    .bind(variant)
    .bind(delta)
    .bind(staff)
    .execute(transaction)
    .await?;
    Ok(())
}

/// Holds `quantity` for an order, if that many are free. Returns how many were really held: zero for a variant that is
/// not counted. `None` means there are not enough, or the variant is gone; nothing was changed.
pub async fn reserve(
    transaction: &mut PgConnection,
    variant: Uuid,
    quantity: i32,
    order: Uuid,
) -> sqlx::Result<Option<i32>> {
    // DATABASE.md: one conditional UPDATE, so two orders can never both take the last piece
    let counted: Option<bool> = sqlx::query_scalar(
        "UPDATE variants SET reserved = reserved + CASE WHEN stock_tracked THEN $2 ELSE 0 END, updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL AND (NOT stock_tracked OR on_hand - reserved >= $2)
         RETURNING stock_tracked",
    )
    .bind(variant)
    .bind(quantity)
    .fetch_optional(&mut *transaction)
    .await?;

    let Some(counted) = counted else {
        return Ok(None);
    };
    if !counted {
        return Ok(Some(0));
    }
    movement(
        transaction,
        variant,
        0,
        quantity,
        "order",
        Some(order),
        None,
    )
    .await?;
    Ok(Some(quantity))
}

async fn movement(
    transaction: &mut PgConnection,
    variant: Uuid,
    on_hand: i32,
    reserved: i32,
    reason: &str,
    order: Option<Uuid>,
    staff: Option<Uuid>,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO stock_movements (id, variant_id, on_hand_delta, reserved_delta, reason, order_id, staff_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(Uuid::now_v7())
    .bind(variant)
    .bind(on_hand)
    .bind(reserved)
    .bind(reason)
    .bind(order)
    .bind(staff)
    .execute(transaction)
    .await?;
    Ok(())
}

/// Frees pieces held for an order that is cancelled. Fails rather than freeing more than is held.
pub async fn release(
    transaction: &mut PgConnection,
    variant: Uuid,
    quantity: i32,
    order: Uuid,
    staff: Uuid,
) -> sqlx::Result<()> {
    // `fetch_one`: no row means the books are wrong, and the whole change is refused
    sqlx::query_scalar::<_, Uuid>(
        "UPDATE variants SET reserved = reserved - $2, updated_at = now() WHERE id = $1 AND reserved >= $2
         RETURNING id",
    )
    .bind(variant)
    .bind(quantity)
    .fetch_one(&mut *transaction)
    .await?;
    let freed = 0_i32.saturating_sub(quantity);
    movement(
        transaction,
        variant,
        0,
        freed,
        "release",
        Some(order),
        Some(staff),
    )
    .await
}

#[derive(Debug, thiserror::Error)]
pub enum TakeError {
    #[error(
        "There are not that many free: pieces held for orders stay, and uncounted goods cannot be written off"
    )]
    NotThere,
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

/// Takes pieces that will not be sold (damaged, expired, lost) off the shelf. Never pieces held for an order.
pub async fn take(
    transaction: &mut PgConnection,
    variant: Uuid,
    quantity: i32,
    staff: Uuid,
) -> Result<(), TakeError> {
    let taken: Option<Uuid> = sqlx::query_scalar(
        "UPDATE variants SET on_hand = on_hand - $2, updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL AND stock_tracked AND on_hand - reserved >= $2
         RETURNING id",
    )
    .bind(variant)
    .bind(quantity)
    .fetch_optional(&mut *transaction)
    .await?;
    if taken.is_none() {
        return Err(TakeError::NotThere);
    }
    let gone = 0_i32.saturating_sub(quantity);
    movement(transaction, variant, gone, 0, "writeoff", None, Some(staff)).await?;
    Ok(())
}

/// Puts written-off pieces back. A variant that is no longer counted has no shelf to put them on: `false`.
pub async fn put_back(
    transaction: &mut PgConnection,
    variant: Uuid,
    quantity: i32,
    staff: Uuid,
) -> sqlx::Result<bool> {
    let put: Option<Uuid> = sqlx::query_scalar(
        "UPDATE variants SET on_hand = on_hand + $2, updated_at = now() WHERE id = $1 AND stock_tracked RETURNING id",
    )
    .bind(variant)
    .bind(quantity)
    .fetch_optional(&mut *transaction)
    .await?;
    if put.is_some() {
        movement(
            transaction,
            variant,
            quantity,
            0,
            "writeoff_undo",
            None,
            Some(staff),
        )
        .await?;
    }
    Ok(put.is_some())
}

/// What was on the shelf when bought goods arrived, and the cost then.
pub struct Received {
    /// Pieces on the shelf before; an uncounted product counts as an empty shelf.
    pub before: i32,
    pub cost_paisa: Option<i64>,
    pub product: Uuid,
}

/// Bought goods arrive: `quantity` more on the shelf, and the variant is counted from now on. `None`: no such variant.
pub async fn receive(
    transaction: &mut PgConnection,
    variant: Uuid,
    quantity: i32,
    staff: Uuid,
) -> sqlx::Result<Option<Received>> {
    let row: Option<(i32, Option<i64>, Uuid)> = sqlx::query_as(
        "WITH before AS (
             SELECT id, CASE WHEN stock_tracked THEN on_hand ELSE 0 END AS shelf, cost_paisa, product_id
             FROM variants WHERE id = $1 AND deleted_at IS NULL FOR NO KEY UPDATE)
         UPDATE variants v SET on_hand = before.shelf + $2, stock_tracked = true, updated_at = now()
         FROM before WHERE v.id = before.id
         RETURNING before.shelf, before.cost_paisa, before.product_id",
    )
    .bind(variant)
    .bind(quantity)
    .fetch_optional(&mut *transaction)
    .await?;
    let Some((before, cost_paisa, product)) = row else {
        return Ok(None);
    };
    movement(
        transaction,
        variant,
        quantity,
        0,
        "purchase",
        None,
        Some(staff),
    )
    .await?;
    Ok(Some(Received {
        before,
        cost_paisa,
        product,
    }))
}

/// A purchase is deleted: its pieces come off the shelf, but only free ones; pieces held for orders stay.
/// `None`: the variant is not counted, so there is no shelf to take them from. Otherwise how many were taken.
pub async fn unreceive(
    transaction: &mut PgConnection,
    variant: Uuid,
    quantity: i32,
    staff: Uuid,
) -> sqlx::Result<Option<i32>> {
    let taken: Option<i32> = sqlx::query_scalar(
        "WITH free AS (
             SELECT id, GREATEST(LEAST($2, on_hand - reserved), 0) AS n
             FROM variants WHERE id = $1 AND stock_tracked FOR NO KEY UPDATE)
         UPDATE variants v SET on_hand = v.on_hand - free.n, updated_at = now()
         FROM free WHERE v.id = free.id
         RETURNING free.n",
    )
    .bind(variant)
    .bind(quantity)
    .fetch_optional(&mut *transaction)
    .await?;
    if let Some(n @ 1..) = taken {
        movement(
            transaction,
            variant,
            0_i32.saturating_sub(n),
            0,
            "purchase_removed",
            None,
            Some(staff),
        )
        .await?;
    }
    Ok(taken)
}

/// The parcel leaves (booked with a courier, or handed over by hand): the pieces held for the order come off the shelf
/// and are no longer held. Fails rather than taking more than is held.
pub async fn ship(
    transaction: &mut PgConnection,
    variant: Uuid,
    quantity: i32,
    order: Uuid,
    staff: Option<Uuid>,
) -> sqlx::Result<()> {
    // `fetch_one`: no row means the books are wrong, and the whole change is refused
    sqlx::query_scalar::<_, Uuid>(
        "UPDATE variants SET on_hand = on_hand - $2, reserved = reserved - $2, updated_at = now()
         WHERE id = $1 AND reserved >= $2 AND on_hand >= $2
         RETURNING id",
    )
    .bind(variant)
    .bind(quantity)
    .fetch_one(&mut *transaction)
    .await?;
    let gone = 0_i32.saturating_sub(quantity);
    movement(
        transaction,
        variant,
        gone,
        gone,
        "deliver",
        Some(order),
        staff,
    )
    .await
}

/// A returned parcel's goods are back on the shelf. A variant that is no longer counted has no shelf to put them on:
/// `false`, nothing changed.
pub async fn came_back(
    transaction: &mut PgConnection,
    variant: Uuid,
    quantity: i32,
    order: Uuid,
    staff: Uuid,
) -> sqlx::Result<bool> {
    let put: Option<Uuid> = sqlx::query_scalar(
        "UPDATE variants SET on_hand = on_hand + $2, updated_at = now()
         WHERE id = $1 AND stock_tracked RETURNING id",
    )
    .bind(variant)
    .bind(quantity)
    .fetch_optional(&mut *transaction)
    .await?;
    if put.is_some() {
        movement(
            transaction,
            variant,
            quantity,
            0,
            "return",
            Some(order),
            Some(staff),
        )
        .await?;
    }
    Ok(put.is_some())
}

/// Sold over the counter: `quantity` pieces leave the shelf now, if that many are free (pieces held for website orders
/// stay). Returns how many really left the shelf: zero for a variant that is not counted. `None`: not enough, or the
/// variant is gone; nothing was changed.
pub async fn sell(
    transaction: &mut PgConnection,
    variant: Uuid,
    quantity: i32,
    sale: Uuid,
    staff: Uuid,
) -> sqlx::Result<Option<i32>> {
    // one conditional UPDATE, so two tills can never both sell the last piece
    let counted: Option<bool> = sqlx::query_scalar(
        "UPDATE variants SET on_hand = on_hand - CASE WHEN stock_tracked THEN $2 ELSE 0 END, updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL AND (NOT stock_tracked OR on_hand - reserved >= $2)
         RETURNING stock_tracked",
    )
    .bind(variant)
    .bind(quantity)
    .fetch_optional(&mut *transaction)
    .await?;
    let Some(counted) = counted else {
        return Ok(None);
    };
    if !counted {
        return Ok(Some(0));
    }
    counter_movement(
        transaction,
        variant,
        0_i32.saturating_sub(quantity),
        "counter_sale",
        sale,
        staff,
    )
    .await?;
    Ok(Some(quantity))
}

/// Pieces brought back to the counter go back on the shelf. A variant that is no longer counted has no shelf to put
/// them on: `false`, and nothing changes.
pub async fn take_back(
    transaction: &mut PgConnection,
    variant: Uuid,
    quantity: i32,
    sale: Uuid,
    staff: Uuid,
) -> sqlx::Result<bool> {
    let put: Option<Uuid> = sqlx::query_scalar(
        "UPDATE variants SET on_hand = on_hand + $2, updated_at = now() WHERE id = $1 AND stock_tracked RETURNING id",
    )
    .bind(variant)
    .bind(quantity)
    .fetch_optional(&mut *transaction)
    .await?;
    if put.is_some() {
        counter_movement(
            transaction,
            variant,
            quantity,
            "counter_return",
            sale,
            staff,
        )
        .await?;
    }
    Ok(put.is_some())
}

async fn counter_movement(
    transaction: &mut PgConnection,
    variant: Uuid,
    on_hand: i32,
    reason: &str,
    sale: Uuid,
    staff: Uuid,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO stock_movements (id, variant_id, on_hand_delta, reserved_delta, reason, counter_sale_id, staff_id)
         VALUES ($1, $2, $3, 0, $4, $5, $6)",
    )
    .bind(Uuid::now_v7())
    .bind(variant)
    .bind(on_hand)
    .bind(reason)
    .bind(sale)
    .bind(staff)
    .execute(transaction)
    .await?;
    Ok(())
}
