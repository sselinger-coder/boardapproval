import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional

import uvicorn
from fastapi import Depends, FastAPI, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import (
    Boolean, Column, DateTime, Enum, ForeignKey, String, Text, create_engine,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Session, relationship, sessionmaker

# ---------------------------------------------------------------------------
# Database setup
# ---------------------------------------------------------------------------

DB_PATH = Path(__file__).parent / "board.db"
engine = create_engine(f"sqlite:///{DB_PATH}", connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


class Base(DeclarativeBase):
    pass


class Board(Base):
    __tablename__ = "boards"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    name = Column(String, nullable=False)
    description = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.utcnow)
    members = relationship("Member", back_populates="board", cascade="all, delete-orphan")
    items = relationship("VotingItem", back_populates="board", cascade="all, delete-orphan")


class Member(Base):
    __tablename__ = "members"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    board_id = Column(String, ForeignKey("boards.id"), nullable=False)
    name = Column(String, nullable=False)
    email = Column(String, default="")
    role = Column(Enum("admin", "member", name="member_role"), default="member")
    token = Column(String, unique=True, default=lambda: str(uuid.uuid4()))
    created_at = Column(DateTime, default=datetime.utcnow)
    board = relationship("Board", back_populates="members")
    votes = relationship("Vote", back_populates="member", cascade="all, delete-orphan")


class VotingItem(Base):
    __tablename__ = "voting_items"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    board_id = Column(String, ForeignKey("boards.id"), nullable=False)
    title = Column(String, nullable=False)
    description = Column(Text, default="")
    item_type = Column(
        Enum("financial_report", "budget_approval", "policy_change", "election", "other",
             name="item_type"),
        default="other",
    )
    status = Column(Enum("draft", "open", "closed", name="item_status"), default="draft")
    result = Column(Enum("passed", "failed", "tie", name="item_result"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    closed_at = Column(DateTime, nullable=True)
    board = relationship("Board", back_populates="items")
    votes = relationship("Vote", back_populates="item", cascade="all, delete-orphan")


class Vote(Base):
    __tablename__ = "votes"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    item_id = Column(String, ForeignKey("voting_items.id"), nullable=False)
    member_id = Column(String, ForeignKey("members.id"), nullable=False)
    choice = Column(Enum("approve", "reject", "abstain", name="vote_choice"), nullable=False)
    voted_at = Column(DateTime, default=datetime.utcnow)
    item = relationship("VotingItem", back_populates="votes")
    member = relationship("Member", back_populates="votes")


Base.metadata.create_all(engine)


# ---------------------------------------------------------------------------
# Seed demo data
# ---------------------------------------------------------------------------

def seed_demo(db: Session) -> None:
    if db.query(Board).count() > 0:
        return

    board = Board(name="Demo HOA Board", description="Homeowners Association – Maple Creek Estates")
    db.add(board)
    db.flush()

    members_data = [
        ("Alice Chen", "alice@example.com", "admin"),
        ("Bob Martinez", "bob@example.com", "admin"),
        ("Carol White", "carol@example.com", "member"),
        ("David Kim", "david@example.com", "member"),
        ("Eve Johnson", "eve@example.com", "member"),
    ]
    members = []
    for name, email, role in members_data:
        m = Member(board_id=board.id, name=name, email=email, role=role)
        db.add(m)
        members.append(m)
    db.flush()

    item1 = VotingItem(
        board_id=board.id,
        title="Q1 2026 Financial Report Approval",
        description=(
            "Review and approve the financial report for Q1 2026. "
            "Total revenue: $48,250. Total expenses: $41,100. Net surplus: $7,150. "
            "Full report attached in the board portal."
        ),
        item_type="financial_report",
        status="open",
    )
    db.add(item1)
    db.flush()

    # Add some votes on item1
    db.add(Vote(item_id=item1.id, member_id=members[0].id, choice="approve"))
    db.add(Vote(item_id=item1.id, member_id=members[1].id, choice="approve"))
    db.add(Vote(item_id=item1.id, member_id=members[2].id, choice="abstain"))

    item2 = VotingItem(
        board_id=board.id,
        title="2026 Annual Budget Approval",
        description=(
            "Vote to approve the 2026 annual operating budget of $195,000. "
            "Includes $40,000 for capital improvements (pool resurfacing, parking lot repaving)."
        ),
        item_type="budget_approval",
        status="closed",
        result="passed",
        closed_at=datetime.utcnow(),
    )
    db.add(item2)
    db.flush()

    db.add(Vote(item_id=item2.id, member_id=members[0].id, choice="approve"))
    db.add(Vote(item_id=item2.id, member_id=members[1].id, choice="approve"))
    db.add(Vote(item_id=item2.id, member_id=members[2].id, choice="approve"))
    db.add(Vote(item_id=item2.id, member_id=members[3].id, choice="reject"))
    db.add(Vote(item_id=item2.id, member_id=members[4].id, choice="approve"))

    item3 = VotingItem(
        board_id=board.id,
        title="Noise Policy Amendment – Quiet Hours Extension",
        description=(
            "Proposal to extend quiet hours from 10 PM–7 AM to 9 PM–8 AM on weekdays. "
            "Submitted following resident petition with 47 signatures."
        ),
        item_type="policy_change",
        status="draft",
    )
    db.add(item3)

    db.commit()

    print("\n" + "=" * 60)
    print("DEMO BOARD CREATED")
    print("=" * 60)
    print(f"Board: {board.name}")
    print("\nMember tokens (use as X-Member-Token header or login code):")
    for m in members:
        print(f"  [{m.role:6}] {m.name:<15} {m.token}")
    print("=" * 60 + "\n")


# ---------------------------------------------------------------------------
# App + middleware
# ---------------------------------------------------------------------------

app = FastAPI(title="Board Voting System", root_path="/api")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_current_member(
    x_member_token: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Member:
    if not x_member_token:
        raise HTTPException(status_code=401, detail="Missing X-Member-Token header")
    member = db.query(Member).filter(Member.token == x_member_token).first()
    if not member:
        raise HTTPException(status_code=401, detail="Invalid token")
    return member


def require_admin(member: Member = Depends(get_current_member)) -> Member:
    if member.role != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return member


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class BoardCreate(BaseModel):
    name: str
    description: str = ""


class MemberCreate(BaseModel):
    name: str
    email: str = ""
    role: str = "member"


class ItemCreate(BaseModel):
    title: str
    description: str = ""
    item_type: str = "other"


class StatusUpdate(BaseModel):
    status: str


class VoteCast(BaseModel):
    choice: str


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def tally(item: VotingItem, db: Session) -> dict:
    votes = db.query(Vote).filter(Vote.item_id == item.id).all()
    counts = {"approve": 0, "reject": 0, "abstain": 0}
    for v in votes:
        counts[v.choice] += 1
    total_members = db.query(Member).filter(Member.board_id == item.board_id).count()
    voted = sum(counts.values())
    return {
        **counts,
        "total_members": total_members,
        "not_voted": total_members - voted,
        "total_voted": voted,
    }


def item_out(item: VotingItem, db: Session, member_id: Optional[str] = None) -> dict:
    my_vote = None
    if member_id:
        v = db.query(Vote).filter(Vote.item_id == item.id, Vote.member_id == member_id).first()
        if v:
            my_vote = v.choice
    return {
        "id": item.id,
        "board_id": item.board_id,
        "title": item.title,
        "description": item.description,
        "item_type": item.item_type,
        "status": item.status,
        "result": item.result,
        "created_at": item.created_at.isoformat(),
        "closed_at": item.closed_at.isoformat() if item.closed_at else None,
        "tally": tally(item, db),
        "my_vote": my_vote,
    }


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/members/me")
def get_me(member: Member = Depends(get_current_member), db: Session = Depends(get_db)):
    return {
        "id": member.id,
        "board_id": member.board_id,
        "name": member.name,
        "email": member.email,
        "role": member.role,
    }


@app.post("/boards", status_code=201)
def create_board(data: BoardCreate, db: Session = Depends(get_db)):
    board = Board(name=data.name, description=data.description)
    db.add(board)
    db.commit()
    return {"id": board.id, "name": board.name, "description": board.description}


@app.get("/boards")
def list_boards(db: Session = Depends(get_db)):
    boards = db.query(Board).order_by(Board.created_at.desc()).all()
    return [
        {
            "id": b.id,
            "name": b.name,
            "description": b.description,
            "created_at": b.created_at.isoformat(),
            "member_count": db.query(Member).filter(Member.board_id == b.id).count(),
            "item_count": db.query(VotingItem).filter(VotingItem.board_id == b.id).count(),
            "open_items": db.query(VotingItem).filter(
                VotingItem.board_id == b.id, VotingItem.status == "open"
            ).count(),
        }
        for b in boards
    ]


@app.post("/boards/{board_id}/members", status_code=201)
def add_member(
    board_id: str,
    data: MemberCreate,
    admin: Member = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if admin.board_id != board_id:
        raise HTTPException(status_code=403, detail="Not a member of this board")
    if data.role not in ("admin", "member"):
        raise HTTPException(status_code=400, detail="role must be 'admin' or 'member'")
    m = Member(board_id=board_id, name=data.name, email=data.email, role=data.role)
    db.add(m)
    db.commit()
    return {"id": m.id, "name": m.name, "email": m.email, "role": m.role, "token": m.token}


@app.get("/boards/{board_id}/members")
def list_members(
    board_id: str,
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    if member.board_id != board_id:
        raise HTTPException(status_code=403, detail="Not a member of this board")
    members = db.query(Member).filter(Member.board_id == board_id).all()
    show_tokens = member.role == "admin"
    return [
        {
            "id": m.id,
            "name": m.name,
            "email": m.email,
            "role": m.role,
            **({"token": m.token} if show_tokens else {}),
        }
        for m in members
    ]


@app.post("/boards/{board_id}/items", status_code=201)
def create_item(
    board_id: str,
    data: ItemCreate,
    admin: Member = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if admin.board_id != board_id:
        raise HTTPException(status_code=403, detail="Not a member of this board")
    valid_types = ("financial_report", "budget_approval", "policy_change", "election", "other")
    if data.item_type not in valid_types:
        raise HTTPException(status_code=400, detail=f"item_type must be one of {valid_types}")
    item = VotingItem(
        board_id=board_id, title=data.title, description=data.description,
        item_type=data.item_type,
    )
    db.add(item)
    db.commit()
    return item_out(item, db, admin.id)


@app.get("/boards/{board_id}/items")
def list_items(
    board_id: str,
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    if member.board_id != board_id:
        raise HTTPException(status_code=403, detail="Not a member of this board")
    items = (
        db.query(VotingItem)
        .filter(VotingItem.board_id == board_id)
        .order_by(VotingItem.created_at.desc())
        .all()
    )
    return [item_out(i, db, member.id) for i in items]


@app.get("/boards/{board_id}/items/{item_id}")
def get_item(
    board_id: str,
    item_id: str,
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    if member.board_id != board_id:
        raise HTTPException(status_code=403, detail="Not a member of this board")
    item = db.query(VotingItem).filter(
        VotingItem.id == item_id, VotingItem.board_id == board_id
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    return item_out(item, db, member.id)


@app.put("/boards/{board_id}/items/{item_id}/status")
def update_item_status(
    board_id: str,
    item_id: str,
    data: StatusUpdate,
    admin: Member = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if admin.board_id != board_id:
        raise HTTPException(status_code=403, detail="Not a member of this board")
    if data.status not in ("draft", "open", "closed"):
        raise HTTPException(status_code=400, detail="status must be draft, open, or closed")
    item = db.query(VotingItem).filter(
        VotingItem.id == item_id, VotingItem.board_id == board_id
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    item.status = data.status
    if data.status == "closed":
        item.closed_at = datetime.utcnow()
        t = tally(item, db)
        if t["approve"] > t["reject"]:
            item.result = "passed"
        elif t["reject"] > t["approve"]:
            item.result = "failed"
        else:
            item.result = "tie"
    db.commit()
    return item_out(item, db, admin.id)


@app.post("/boards/{board_id}/items/{item_id}/votes", status_code=201)
def cast_vote(
    board_id: str,
    item_id: str,
    data: VoteCast,
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    if member.board_id != board_id:
        raise HTTPException(status_code=403, detail="Not a member of this board")
    if data.choice not in ("approve", "reject", "abstain"):
        raise HTTPException(status_code=400, detail="choice must be approve, reject, or abstain")
    item = db.query(VotingItem).filter(
        VotingItem.id == item_id, VotingItem.board_id == board_id
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    if item.status != "open":
        raise HTTPException(status_code=409, detail="Voting is not open for this item")
    existing = db.query(Vote).filter(
        Vote.item_id == item_id, Vote.member_id == member.id
    ).first()
    if existing:
        existing.choice = data.choice
        existing.voted_at = datetime.utcnow()
    else:
        db.add(Vote(item_id=item_id, member_id=member.id, choice=data.choice))
    db.commit()
    return item_out(item, db, member.id)


@app.get("/boards/{board_id}/items/{item_id}/votes")
def get_votes(
    board_id: str,
    item_id: str,
    member: Member = Depends(get_current_member),
    db: Session = Depends(get_db),
):
    if member.board_id != board_id:
        raise HTTPException(status_code=403, detail="Not a member of this board")
    item = db.query(VotingItem).filter(
        VotingItem.id == item_id, VotingItem.board_id == board_id
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    votes = db.query(Vote).filter(Vote.item_id == item_id).all()
    if member.role == "admin":
        members_map = {
            m.id: m for m in db.query(Member).filter(Member.board_id == board_id).all()
        }
        return [
            {
                "member_id": v.member_id,
                "member_name": members_map[v.member_id].name if v.member_id in members_map else "Unknown",
                "choice": v.choice,
                "voted_at": v.voted_at.isoformat(),
            }
            for v in votes
        ]
    own = next((v for v in votes if v.member_id == member.id), None)
    if own:
        return [{"choice": own.choice, "voted_at": own.voted_at.isoformat()}]
    return []


# ---------------------------------------------------------------------------
# Startup: seed + mount static files
# ---------------------------------------------------------------------------

@app.on_event("startup")
def startup():
    db = SessionLocal()
    try:
        seed_demo(db)
    finally:
        db.close()


FRONTEND_DIR = Path(__file__).parent.parent / "frontend"
if FRONTEND_DIR.exists():
    # Mount API first, then fall back to static files
    from fastapi import Request
    from fastapi.responses import FileResponse

    @app.get("/", include_in_schema=False)
    def serve_index():
        return FileResponse(FRONTEND_DIR / "index.html")

    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
