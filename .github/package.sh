# Changes to the unpacked .deb in $1 (called by the shared release workflow, with $PACKAGE and $VERSION):
# - Version with the epoch 1: the metapackage `codedeck` it replaces was 1.0.
# - The viewers CodeDeck opens things in are recommended (the metapackage did that).
# - `codeck`, the earlier name (D26), stays as a link; the transitional package `codeck` 1.0
#   (bespex/apt) pulls this one in, older `codeck` and `code-deck` are replaced.
control="$1/DEBIAN/control"
sed -i "s/^Version: .*/Version: 1:$VERSION/" "$control"
cat >> "$control" <<'FIELDS'
Recommends: marq, dirq, jayq
Replaces: code-deck, codeck (<< 1.0)
Conflicts: code-deck, codeck (<< 1.0)
Provides: code-deck
FIELDS
ln -s "$PACKAGE" "$1/usr/bin/codeck"
