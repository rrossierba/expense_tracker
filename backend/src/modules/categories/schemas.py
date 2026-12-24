"""Request and response schemas of the categories and tags."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from src.core.schemas import InputModel, PartialUpdate
from src.modules.categories.models import CategoryType


class CategoryBase(BaseModel):
    """Fields shared by category creation and responses."""

    name: str = Field(..., min_length=1, max_length=100)
    type: CategoryType = Field(default=CategoryType.EXPENSE)
    parent_id: uuid.UUID | None = Field(
        default=None,
        description="Optional parent category ID for subcategories",
    )
    icon: str | None = Field(default=None, max_length=50)
    color: str | None = Field(default=None, max_length=30)


class CategoryCreate(CategoryBase, InputModel):
    """Data to create a category or subcategory."""

    pass


class CategoryUpdate(PartialUpdate):
    """Partial update of a category: only the fields sent are changed."""

    nullable_fields = frozenset({"parent_id", "icon", "color"})

    name: str | None = Field(default=None, min_length=1, max_length=100)
    type: CategoryType | None = None
    parent_id: uuid.UUID | None = None
    icon: str | None = Field(default=None, max_length=50)
    color: str | None = Field(default=None, max_length=30)
    is_archived: bool | None = None


class CategoryResponse(CategoryBase):
    """A category with its subcategories; `user_id` is null for system defaults."""

    id: uuid.UUID
    user_id: uuid.UUID | None
    is_archived: bool
    created_at: datetime
    updated_at: datetime
    subcategories: list["CategoryResponse"] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


class TagBase(BaseModel):
    """Fields shared by tag creation and responses."""

    name: str = Field(..., min_length=1, max_length=50)
    color: str | None = Field(default=None, max_length=30)


class TagCreate(TagBase, InputModel):
    """Data to create a tag."""

    pass


class TagUpdate(PartialUpdate):
    """Partial update of a tag: only the fields sent are changed."""

    nullable_fields = frozenset({"color"})

    name: str | None = Field(default=None, min_length=1, max_length=50)
    color: str | None = Field(default=None, max_length=30)


class TagResponse(TagBase):
    """A tag of the user."""

    id: uuid.UUID
    user_id: uuid.UUID
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

